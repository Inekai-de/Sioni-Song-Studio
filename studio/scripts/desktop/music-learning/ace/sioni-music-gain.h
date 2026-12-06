#pragma once
#include "qwen3-lm.h"
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <string>
#include <vector>

namespace sioni_music {
namespace fs = std::filesystem;
constexpr uint32_t file_magic = 0x31414d53; // SMA1
struct Weights {
    uint32_t width = 0;
    uint64_t model_signature = 0;
    uint64_t steps = 0;
    std::vector<float> gain, first, second;
};
inline uint64_t signature(const fs::path& model) {
    std::ifstream in(model, std::ios::binary);
    if (!in) return 0;
    std::error_code err;
    auto length = fs::file_size(model, err);
    if (err || length < 65536) return 0;
    uint64_t result = 1469598103934665603ULL ^ length;
    char bytes[32768];
    for (auto off : {uint64_t(0), static_cast<uint64_t>(length - sizeof bytes)}) {
        in.seekg(off);
        if (!in.read(bytes, sizeof bytes)) return 0;
        for (auto b : bytes) result = (result ^ static_cast<uint8_t>(b)) * 1099511628211ULL;
    }
    return result;
}
inline bool read(const fs::path& path, uint64_t id, int width, Weights& w) {
    std::ifstream in(path, std::ios::binary);
    uint32_t magic = 0;
    if (width < 1 || width > 16384 || !id || !in.read((char*)&magic,4) || magic != file_magic ||
        !in.read((char*)&w.width,4) || w.width != (unsigned)width ||
        !in.read((char*)&w.model_signature,8) || w.model_signature != id ||
        !in.read((char*)&w.steps,8)) return false;
    for (auto* values : {&w.gain,&w.first,&w.second}) {
        values->resize(width);
        if (!in.read((char*)values->data(),width*sizeof(float)) ||
            !std::all_of(values->begin(), values->end(), [](float x){ return std::isfinite(x); })) return false;
    }
    return in.peek() == EOF && std::all_of(w.gain.begin(),w.gain.end(),[](float x){return x>=0.75f && x<=1.25f;});
}
inline bool write(const fs::path& path, const Weights& w) {
    std::ofstream out(path, std::ios::binary | std::ios::trunc);
    out.write((const char*)&file_magic,4).write((const char*)&w.width,4);
    out.write((const char*)&w.model_signature,8).write((const char*)&w.steps,8);
    for (auto* values : {&w.gain,&w.first,&w.second})
        out.write((const char*)values->data(), values->size()*sizeof(float));
    out.close();
    return bool(out);
}
inline fs::path active_file(const fs::path& model) {
#ifdef _WIN32
    auto base = _wgetenv(L"LOCALAPPDATA");
    if (!base) return {};
    return fs::path(base)/"de.sioni.songstudio"/"Training"/(model.filename().u8string()+".active");
#else
    const char* base=std::getenv("SIONI_TRAINING_DIR");
    return base ? fs::u8path(base)/(model.filename().string()+".active") : fs::path{};
#endif
}
// Its lifetime is one codes phase. Analysis and lyric generation use the original norm.
struct GenerationNorm {
    Qwen3LM* model;
    ggml_context* ctx = nullptr;
    ggml_backend_buffer_t buffer = nullptr;
    ggml_tensor* value = nullptr;
    GenerationNorm(Qwen3LM* m, const char* file):model(m) {
        const auto path=fs::u8path(file), active=active_file(path);
        std::error_code ec;
        if (active.empty() || !fs::is_regular_file(active.parent_path()/"use-profile",ec) || !fs::is_regular_file(active,ec)) return;
        Weights w;
        if (!read(active,signature(path),m->cfg.hidden_size,w)) {
            fprintf(stderr,"[Sioni Music LM] Incompatible training profile, using original.\n"); return;
        }
        ctx=ggml_init({2*ggml_tensor_overhead()+512,nullptr,true});
        if (!ctx) return;
        auto* t=ggml_new_tensor_1d(ctx,GGML_TYPE_F32,w.width);
        buffer=ggml_backend_alloc_ctx_tensors(ctx,m->backend);
        if (!buffer) return;
        std::vector<float> gains(w.width);
        if (ggml_nelements(m->final_norm)!=(int64_t)w.width) return;
        if (m->final_norm->type==GGML_TYPE_F32) {
            ggml_backend_tensor_get(m->final_norm,gains.data(),0,gains.size()*sizeof(float));
        } else {
            const auto* traits=ggml_get_type_traits(m->final_norm->type);
            if (!traits || !traits->to_float) return;
            std::vector<uint8_t> raw(ggml_nbytes(m->final_norm));
            ggml_backend_tensor_get(m->final_norm,raw.data(),0,raw.size());
            traits->to_float(raw.data(),gains.data(),w.width);
        }
        for(size_t i=0;i<gains.size();++i) gains[i]*=w.gain[i];
        ggml_backend_tensor_set(t,gains.data(),0,gains.size()*sizeof(float));
        value=t;
        fprintf(stderr,"[Sioni Music LM] Personal audio profile, %llu steps.\n",(unsigned long long)w.steps);
    }
    ~GenerationNorm() {
        if(value && model->batch_graph.graph.sched_allocated) {
            static_graph_release(&model->batch_graph.graph,model->sched);
            model->batch_graph.built=false;
        }
        if(buffer)ggml_backend_buffer_free(buffer);
        if(ctx)ggml_free(ctx);
    }
};
}
