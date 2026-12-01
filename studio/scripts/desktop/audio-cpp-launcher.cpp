#include <audiocpp.h>

#include "audio-cpp-wav.h"

#include <algorithm>
#include <bit>
#include <cmath>
#include <cstdio>
#include <filesystem>
#if defined(_WIN32)
#include <windows.h>
#else
#include <dlfcn.h>
#endif
#include <fstream>
#include <limits>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

namespace {
void check(audiocpp_status status) {
    if (status != AUDIOCPP_OK) {
        throw std::runtime_error(audiocpp_last_error());
    }
}

// A session owns its model, which in turn needs the registry. Destruction is in reverse order.
struct Resident {
    std::unique_ptr<audiocpp_registry, decltype(&audiocpp_registry_free)> registry{nullptr, audiocpp_registry_free};
    std::unique_ptr<audiocpp_model, decltype(&audiocpp_model_free)> model{nullptr, audiocpp_model_free};
    std::unique_ptr<audiocpp_session, decltype(&audiocpp_session_free)> session{nullptr, audiocpp_session_free};
    std::vector<std::string> key;
};
struct StudioCache {
    std::mutex operation, status;
    std::unique_ptr<Resident> slot;
    std::string path;
    int phase = 0;
    unsigned long long loads = 0;
    void publish(int state, const std::string &file) {
        std::lock_guard lock(status);
        phase = state;
        path = file;
        if (state == 2) ++loads;
    }
};
// The OS releases a live device at process exit. Never tear down Vulkan under the Windows loader lock.
StudioCache &studio_cache() { static auto *cache = new StudioCache(); return *cache; }
using StudioStage = int (*)(void *, const char *);
thread_local StudioStage studio_stage = nullptr;
thread_local void *studio_context = nullptr;
thread_local std::string studio_error;
void stage(const char *name) {
    if (studio_stage) {
        if (!studio_stage(studio_context, name)) throw std::runtime_error("Abgebrochen.");
        return;
    }
    std::printf("stage=%s\n", name);
    std::fflush(stdout);
}

void log_message(audiocpp_log_level, const char *text, void *) {
    std::fputs(text, stderr);
}

const char *load_reference_resampler() {
#if defined(_WIN32)
    throw std::runtime_error("SOXR is required for this reference model.");
#else
    // The native runtime resolves SOXR by its install name. Load the signed sibling first.
    auto *bundled = dlopen("@loader_path/libsoxr.dylib", RTLD_NOW | RTLD_LOCAL);
    if (!bundled) throw std::runtime_error("Could not load bundled libsoxr.dylib");
    auto *resolved = dlopen("libsoxr.dylib", RTLD_NOW | RTLD_NOLOAD);
    if (resolved != bundled) throw std::runtime_error("Could not resolve the bundled SOXR install name");
    dlclose(resolved);

    auto version = reinterpret_cast<const char *(*)()>(dlsym(bundled, "soxr_version"));
    if (!version) throw std::runtime_error("Bundled SOXR did not report its version");
    return version();
#endif
}

template <typename Integer>
void write_value(std::ostream &stream, Integer value) {
    static_assert(std::endian::native == std::endian::little);
    stream.write(reinterpret_cast<const char *>(&value), sizeof(value));
}

void write_wav(const char *path, const audiocpp_result *result) {
    const float *samples = nullptr;
    size_t frames = 0;
    int sample_rate = 0;
    int channels = 0;
    check(audiocpp_result_audio(result, &samples, &frames, &sample_rate, &channels));
    constexpr auto max_wave_bytes = std::numeric_limits<uint32_t>::max() - 36;
    if (!samples || frames == 0 || channels < 1 || channels > 2 || sample_rate <= 0 ||
        sample_rate > 384000 || frames > max_wave_bytes / (sizeof(int16_t) * channels)) {
        throw std::runtime_error("Invalid audio output");
    }
    const auto sample_count = frames * channels;
    const auto data_bytes = static_cast<uint32_t>(sample_count * sizeof(int16_t));
    const auto frame_bytes = static_cast<uint16_t>(channels * sizeof(int16_t));

    // One gain for the whole stereo recording preserves dynamics and the stereo image.
    // Leave sample-peak headroom before PCM conversion and subsequent MP3 encoding.
    float peak = 0.0F;
    for (size_t i = 0; i < sample_count; ++i) {
        if (!std::isfinite(samples[i])) throw std::runtime_error("Non-finite audio sample");
        peak = std::max(peak, std::abs(samples[i]));
    }
    constexpr float ceiling = 0.89125094F;  // -1 dBFS
    const float gain = peak > ceiling ? ceiling / peak : 1.0F;

    std::ofstream output;
    output.exceptions(std::ios::failbit | std::ios::badbit);
    output.open(std::filesystem::u8path(path), std::ios::binary | std::ios::trunc);
    output.write("RIFF", 4);
    write_value(output, data_bytes + uint32_t{36});
    output.write("WAVEfmt ", 8);
    write_value(output, uint32_t{16});
    write_value(output, uint16_t{1});
    write_value(output, static_cast<uint16_t>(channels));
    write_value(output, static_cast<uint32_t>(sample_rate));
    write_value(output, static_cast<uint32_t>(sample_rate * frame_bytes));
    write_value(output, frame_bytes);
    write_value(output, uint16_t{16});
    output.write("data", 4);
    write_value(output, data_bytes);

    std::vector<int16_t> pcm(32768);
    for (size_t offset = 0; offset < sample_count; offset += pcm.size()) {
        const size_t count = std::min(pcm.size(), sample_count - offset);
        for (size_t index = 0; index < count; ++index) {
            const float sample = samples[offset + index] * gain;
            pcm[index] = static_cast<int16_t>(std::lround(std::clamp(sample, -1.0F, 1.0F) * 32767.0F));
        }
        output.write(reinterpret_cast<const char *>(pcm.data()), count * sizeof(int16_t));
    }
    output.close();
}

template <typename SetOption>
void set_option(std::string_view pair, SetOption set) {
    const auto equals = pair.find('=');
    if (equals == 0 || equals == std::string_view::npos) {
        throw std::runtime_error("Expected key=value runtime option");
    }
    const auto key = std::string(pair.substr(0, equals));
    check(set(key.c_str(), pair.data() + equals + 1));
}
}

extern "C" int music_generator_engine_main_v1(int argc, char **argv) {
    try {
        if (argc == 2 && std::string_view(argv[1]) == "--version") {
            std::printf("audio.cpp %s\n", audiocpp_build_version());
            return 0;
        }
        if (argc == 2 && std::string_view(argv[1]) == "--check-soxr") {
            std::puts(load_reference_resampler());
            return 0;
        }
        std::unique_ptr<audiocpp_options, decltype(&audiocpp_options_free)> session_options(
            audiocpp_options_create(), audiocpp_options_free);
        std::unique_ptr<audiocpp_request, decltype(&audiocpp_request_free)> request(
            audiocpp_request_create(), audiocpp_request_free);
        if (!session_options || !request) throw std::bad_alloc();

        audiocpp_model_config model_config{};
        audiocpp_backend_config backend{nullptr, 0, 4};
        const char *task = nullptr;
        const char *model_path = nullptr;
        const char *output_path = nullptr;
        const char *audio_path = nullptr;
        bool prepare_only = false;
        std::vector<std::string> options_key;
        for (int index = 1; index < argc; ++index) {
            const std::string_view flag = argv[index];
            if (flag == "--prepare") { prepare_only = true; continue; }
            if (flag == "--log") {
                audiocpp_log_set(log_message, nullptr);
                continue;
            }
            if (++index == argc) throw std::runtime_error("Missing value for " + std::string(flag));
            const char *value = argv[index];
            if (flag == "--task") task = value;
            else if (flag == "--family") model_config.family_hint = value;
            else if (flag == "--model") model_path = value;
            else if (flag == "--model-spec-override") model_config.model_spec_override = value;
            else if (flag == "--backend") backend.backend = value;
            else if (flag == "--text") check(audiocpp_request_set_text(request.get(), value, nullptr));
            else if (flag == "--lyrics") check(audiocpp_request_set_option(request.get(), "lyrics", value));
            else if (flag == "--seed") check(audiocpp_request_set_option(request.get(), "seed", value));
            else if (flag == "--request-option") {
                set_option(value, [&](auto key, auto val) { return audiocpp_request_set_option(request.get(), key, val); });
            } else if (flag == "--session-option") {
                options_key.emplace_back(value);
                set_option(value, [&](auto key, auto val) { return audiocpp_options_set(session_options.get(), key, val); });
            } else if (flag == "--out") output_path = value;
            else if (flag == "--audio") audio_path = value;
            else throw std::runtime_error("Unsupported option " + std::string(flag));
        }
        if (!task || std::string_view(task) != "gen" || !model_config.family_hint ||
            !model_path || !backend.backend || (!output_path && !prepare_only)) {
            throw std::runtime_error("Expected --task gen, --family, --model, --backend and --out");
        }
        if (audio_path) {
            if (std::string_view(model_config.family_hint) == "mulacover") load_reference_resampler();
            const auto audio = audio_cpp::read_reference_wav(audio_path);
            check(audiocpp_request_set_audio(request.get(), audio.samples.data(),
                audio.samples.size() / audio.channels, audio.sample_rate, audio.channels));
        }

        auto &cache = studio_cache();
        std::lock_guard serialize(cache.operation);
        // The CLI has the same lifetime as one call. The embedded module reuses the active session.
        std::sort(options_key.begin(), options_key.end());
        options_key.insert(options_key.begin(), {model_path, model_config.family_hint,
            model_config.model_spec_override ? model_config.model_spec_override : "", backend.backend, task});
        if (!cache.slot || cache.slot->key != options_key) {
            stage("loading");
            cache.publish(1, model_path);
            cache.slot.reset();
            try {
                auto fresh = std::make_unique<Resident>();
                audiocpp_registry *registry = nullptr;
                check(audiocpp_registry_create(nullptr, &registry));
                fresh->registry.reset(registry);
                audiocpp_model *model = nullptr;
                check(audiocpp_model_load(registry, model_path, &model_config, nullptr, &model));
                fresh->model.reset(model);
                audiocpp_session *session = nullptr;
                check(audiocpp_session_create(model, task, "offline", &backend, session_options.get(), &session));
                fresh->session.reset(session);
                if (prepare_only) {
                    check(audiocpp_request_set_text(request.get(), "Instrumental music", nullptr));
                    check(audiocpp_request_set_option(request.get(), "duration_sec", "5"));
                }
                check(audiocpp_session_prepare(session, request.get()));
                fresh->key = options_key;
                cache.slot = std::move(fresh);
                cache.publish(2, model_path);
            } catch (...) {
                cache.publish(3, model_path);
                throw;
            }
        }
        if (prepare_only) return 0;
        stage("generating");
        audiocpp_result *result_handle = nullptr;
        check(audiocpp_session_run(cache.slot->session.get(), request.get(), &result_handle));
        const std::unique_ptr<audiocpp_result, decltype(&audiocpp_result_free)> result(
            result_handle, audiocpp_result_free);
        stage("writing");
        write_wav(output_path, result.get());
        stage("complete");
        return 0;
    } catch (const std::exception &error) {
        if (studio_stage) studio_error = error.what();
        else std::fprintf(stderr, "audio.cpp: %s\n", error.what());
        return 1;
    }
}

#if defined(_WIN32)
#define SIONI_EXPORT __declspec(dllexport)
#else
#define SIONI_EXPORT __attribute__((visibility("default")))
#endif
extern "C" SIONI_EXPORT int SioniStableStatus(char *path, size_t capacity, unsigned long long *loads) {
    auto &cache = studio_cache();
    std::lock_guard lock(cache.status);
    if (path && capacity) std::snprintf(path, capacity, "%s", cache.path.c_str());
    if (loads) *loads = cache.loads;
    return cache.phase;
}
extern "C" SIONI_EXPORT void SioniStableRelease() {
    auto &cache = studio_cache();
    std::lock_guard lock(cache.operation);
    cache.slot.reset();
    cache.publish(0, "");
}

extern "C" SIONI_EXPORT int SioniStableRender(int argc, char **argv, StudioStage progress, void *context, char *error, size_t capacity) {
    studio_stage=progress;
    studio_context=context;
    studio_error.clear();
    int result=music_generator_engine_main_v1(argc, argv);
    if (capacity && error) std::snprintf(error,capacity,"%s",studio_error.c_str());
    studio_stage=nullptr;
    studio_context=nullptr;
    return result;
}

#if defined(_WIN32)
// The Windows process receives UTF-16 paths and song descriptions. The SDK uses UTF-8.
int wmain(int argc, wchar_t **wide) {
    std::vector<std::string> arguments;
    arguments.reserve(argc);
    for (int i = 0; i < argc; ++i) {
        const int length = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, wide[i], -1, nullptr, 0, nullptr, nullptr);
        if (!length) return 2;
        std::string value(length, '\0');
        if (!WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, wide[i], -1, value.data(), length, nullptr, nullptr)) return 2;
        value.pop_back();
        arguments.emplace_back(std::move(value));
    }
    std::vector<char *> argv;
    for (auto &value : arguments) argv.push_back(value.data());
    return music_generator_engine_main_v1(argc, argv.data());
}
#endif
