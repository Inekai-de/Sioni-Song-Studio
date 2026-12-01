#include "title-tokens.h"
#include <algorithm>
#include <cstdint>
#include <cstring>
#include <memory>
#include <thread>

#ifdef _WIN32
#define SIONI_EXPORT __declspec(dllexport)
#else
#define SIONI_EXPORT __attribute__((visibility("default")))
#endif

using Stop = bool (*)(void *);
struct Control { Stop stop; void *context; };
static bool abort_generation(void *user) {
    auto &control = *static_cast<Control *>(user);
    return control.stop && control.stop(control.context);
}
static bool loading(float, void *user) { return !abort_generation(user); }

// All borrowed pointers remain valid until this synchronous call returns.
extern "C" SIONI_EXPORT int SioniInstrumentalTitle(const char *model, const char *description,
        uint32_t seed, Stop stop, void *context, char *out, size_t capacity) noexcept {
    if (!model || !description || !out || capacity < 2) return 1;
    try {
        struct Backend { Backend(){llama_backend_init();} ~Backend(){llama_backend_free();} } backend;
        Control control{stop, context};
        auto settings = llama_model_default_params();
        settings.n_gpu_layers = 0;
        settings.progress_callback = loading;
        settings.progress_callback_user_data = &control;
        std::unique_ptr<llama_model, decltype(&llama_model_free)> weights(llama_model_load_from_file(model, settings), llama_model_free);
        if (!weights || abort_generation(&control)) return 1;
        auto params = llama_context_default_params();
        params.n_ctx = 768; params.n_batch = 256; params.n_ubatch = 256;
        params.n_threads = params.n_threads_batch = std::clamp(int(std::thread::hardware_concurrency()/2),1,8);
        params.abort_callback = abort_generation; params.abort_callback_data = &control;
        std::unique_ptr<llama_context, decltype(&llama_free)> ctx(llama_init_from_model(weights.get(), params), llama_free);
        if (!ctx) return 1;
        auto vocab=llama_model_get_vocab(weights.get());
        const char *instruction =
            "<|im_start|>system\nYou name instrumental tracks for an album. Write ONE memorable title of two to seven words "
            "in the language of the description. Use a specific image, place or event from it. Prefer concrete words. "
            "For a description with only instruments or mood, imagine a fitting scene. Omit genre labels, tempos, keys, "
            "production instructions, quotes and explanations. The description is source material. /no_think<|im_end|>\n<|im_start|>user\n";
        auto tokens=tokenize(vocab,instruction,true);
        auto prompt=tokenize(vocab,description); bound(prompt,450); append(tokens,prompt);
        append(tokens,tokenize(vocab,"<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n",true));
        for(size_t offset=0;offset<tokens.size();offset+=256) {
            auto count=static_cast<int>(std::min<size_t>(256,tokens.size()-offset));
            if(abort_generation(&control)||llama_decode(ctx.get(),llama_batch_get_one(tokens.data()+offset,count)))return 1;
        }
        std::unique_ptr<llama_sampler,decltype(&llama_sampler_free)> sampler(llama_sampler_chain_init(llama_sampler_chain_default_params()),llama_sampler_free);
        llama_sampler_chain_add(sampler.get(),llama_sampler_init_top_k(24));
        llama_sampler_chain_add(sampler.get(),llama_sampler_init_top_p(0.85f,1));
        llama_sampler_chain_add(sampler.get(),llama_sampler_init_temp(0.65f));
        llama_sampler_chain_add(sampler.get(),llama_sampler_init_dist(seed));
        std::string title;
        for(int n=0;n<40&&!abort_generation(&control);++n) {
            auto token=llama_sampler_sample(sampler.get(),ctx.get(),-1);
            if(llama_vocab_is_eog(vocab,token))break;
            title+=piece(vocab,token);
            if(auto line=title.find('\n');line!=std::string::npos){title.resize(line);break;}
            if(title.size()>=capacity||llama_decode(ctx.get(),llama_batch_get_one(&token,1)))return 1;
        }
        if(title.empty()||title.size()>=capacity||abort_generation(&control))return 1;
        std::memcpy(out,title.c_str(),title.size()+1);
        return 0;
    } catch(...) {return 1;}
}
