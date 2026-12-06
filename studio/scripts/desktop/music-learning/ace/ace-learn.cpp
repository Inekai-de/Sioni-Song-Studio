#include "bpe.h"
#include "prompt.h"
#include "request.h"
#include "sioni-music-gain.h"
#include "sioni-training-progress.h"
#include <random>
#include <set>
#include <sstream>
#include <stdexcept>
#ifdef _WIN32
#include "desktop-windows-paths.h"
#define main desktop_main
#endif
using namespace sioni_music;

// Learn a bounded per-channel scale on the LM's actual normalized hidden states.
// The frozen audio vocabulary supplies both the target vector and sampled negatives.
static double update(Qwen3LM& lm, const float* states, const int* codes, int count,
                     Weights& w, std::mt19937& random, bool evaluate=false) {
    std::set<int> unique(codes,codes+count);
    std::uniform_int_distribution<int> pick(0,63999);
    while(unique.size()<256) unique.insert(pick(random));
    std::vector<int> choices(unique.begin(),unique.end()), idx(choices);
    for(auto& c:idx)c+=AUDIO_CODE_BASE;
    const int k=(int)choices.size(), h=lm.cfg.hidden_size;
    std::vector<float> labels((size_t)count*k,0);
    for(int t=0;t<count;t++)
        labels[(size_t)t*k+(std::lower_bound(choices.begin(),choices.end(),codes[t])-choices.begin())]=1.0f;

    auto* ctx=ggml_init({512*1024,nullptr,true});
    if(!ctx)throw std::runtime_error("graph memory");
    auto* x=ggml_new_tensor_2d(ctx,GGML_TYPE_F32,h,count);
    auto* ids=ggml_new_tensor_1d(ctx,GGML_TYPE_I32,k);
    auto* gain=ggml_new_tensor_1d(ctx,GGML_TYPE_F32,h);
    auto* truth=ggml_new_tensor_2d(ctx,GGML_TYPE_F32,k,count);
    for(auto* t:{x,ids,gain,truth})ggml_set_input(t);
    auto* emb=ggml_get_rows(ctx,lm.embed_tokens,ids);
    auto* scores=ggml_mul_mat(ctx,emb,ggml_mul(ctx,x,gain));
    auto* probs=ggml_soft_max(ctx,scores);
    auto* dy=ggml_sub(ctx,probs,truth);
    auto* dx=ggml_mul_mat(ctx,ggml_cont(ctx,ggml_transpose(ctx,emb)),dy);
    auto* gradient=ggml_sum_rows(ctx,ggml_cont(ctx,ggml_transpose(ctx,ggml_mul(ctx,dx,x))));
    ggml_set_output(probs);ggml_set_output(gradient);
    auto* graph=ggml_new_graph_custom(ctx,64,false);
    ggml_build_forward_expand(graph,evaluate ? probs : gradient);
    auto* buffer=ggml_backend_alloc_ctx_tensors(ctx,lm.backend);
    if(!buffer){ggml_free(ctx);throw std::runtime_error("adapter device allocation");}
    struct Cleanup {ggml_backend_buffer_t b;ggml_context* c;~Cleanup(){ggml_backend_buffer_free(b);ggml_free(c);}} cleanup{buffer,ctx};
    ggml_backend_tensor_set(x,states,0,(size_t)count*h*sizeof(float));
    ggml_backend_tensor_set(ids,idx.data(),0,idx.size()*sizeof(int));
    ggml_backend_tensor_set(gain,w.gain.data(),0,h*sizeof(float));
    ggml_backend_tensor_set(truth,labels.data(),0,labels.size()*sizeof(float));
    if(ggml_backend_graph_compute(lm.backend,graph)!=GGML_STATUS_SUCCESS)throw std::runtime_error("adapter gradient on selected device failed");
    std::vector<float> grad(h), predicted(labels.size());
    if (!evaluate) ggml_backend_tensor_get(gradient,grad.data(),0,h*sizeof(float));
    ggml_backend_tensor_get(probs,predicted.data(),0,predicted.size()*sizeof(float));
    double loss=0.0;
    for(size_t i=0;i<labels.size();++i) if(labels[i])loss-=std::log(std::max(predicted[i],1e-20f));
    if(!std::isfinite(loss))throw std::runtime_error("non-finite training loss");
    if(!evaluate){
        ++w.steps;
        const double correction1=1-std::pow(0.9,(double)w.steps);
        const double correction2=1-std::pow(0.999,(double)w.steps);
        for(int i=0;i<h;i++){
            const float g=grad[i]/count;
            if(!std::isfinite(g))throw std::runtime_error("non-finite gradient");
            w.first[i]=0.9f*w.first[i]+0.1f*g;
            w.second[i]=0.999f*w.second[i]+0.001f*g*g;
            const double step=(w.first[i]/correction1)/(std::sqrt(w.second[i]/correction2)+1e-8);
            w.gain[i]=std::clamp(float(w.gain[i]-0.002*step-0.00005*(w.gain[i]-1.0)),0.75f,1.25f);
        }
    }
    return loss/count;
}
static void run(const char* model, const char* data, const char* prev, const char* next, const char* device){
    if(!backend_set_device(device))throw std::runtime_error("requested learning device unavailable");
    AceRequest req;request_init(&req);
    if(!request_parse(&req,data))throw std::runtime_error("invalid analysis");
    std::vector<int> codes;
    std::stringstream input(req.audio_codes);std::string word;
    while(std::getline(input,word,',')){
        size_t used=0;int x=std::stoi(word,&used);
        if(used!=word.size() || x<0 || x>=64000 || codes.size()>=30000)throw std::runtime_error("invalid audio codes");
        codes.push_back(x);
    }
    if(codes.size()<2)throw std::runtime_error("recording has too few audio codes");
    sioni_training_progress("lm_load");
    BPETokenizer tokenizer;
    if(!load_bpe_from_gguf(&tokenizer,model))throw std::runtime_error("missing LM tokenizer");
    AcePrompt a{req.caption,req.lyrics,req.duration,req.bpm,req.keyscale,req.timesignature,req.vocal_language};
    auto prompt=build_lm_prompt_with_cot(tokenizer,a,build_cot_yaml(a));
    if(prompt.empty() || prompt.size()+codes.size()>8192)throw std::runtime_error("analysis exceeds training context");
    Qwen3LM lm{};
    if(!qw3lm_load(&lm,model,(int)(prompt.size()+codes.size()+16),1))throw std::runtime_error("music LM unavailable");
    struct Model {Qwen3LM* m;~Model(){qw3lm_free(m);}} guard{&lm};
    auto type=ggml_backend_dev_type(ggml_backend_get_device(lm.backend));
    if(std::string(device)!="CPU" && type==GGML_BACKEND_DEVICE_TYPE_CPU)throw std::runtime_error("GPU training required");
    Weights w;const int h=lm.cfg.hidden_size;
    w.width=h;w.model_signature=signature(fs::u8path(model));
    if(!w.model_signature)throw std::runtime_error("cannot identify model");
    w.gain.assign(h,1);w.first.assign(h,0);w.second.assign(h,0);
    if(std::string(prev)!="-" && !read(fs::u8path(prev),w.model_signature,h,w))throw std::runtime_error("incompatible checkpoint");
    constexpr int batch=64;
    std::vector<float> hidden((size_t)h*batch), shifted(hidden.size()), last(h);
    sioni_training_progress("context",0,prompt.size());
    for(size_t off=0;off<prompt.size();off+=batch){
        int n=(int)std::min<size_t>(batch,prompt.size()-off);
        qw3lm_forward(&lm,prompt.data()+off,n,0,nullptr,nullptr,hidden.data());
        std::copy_n(hidden.data()+(n-1)*h,h,last.data());
        sioni_training_progress("context",off+n,prompt.size());
    }
    std::mt19937 rng(25793u+(unsigned)w.steps);
    double sum=0,after=0;
    sioni_training_progress("learn",0,codes.size());
    for(size_t off=0;off<codes.size();off+=batch){
        int n=(int)std::min<size_t>(batch,codes.size()-off);
        std::vector<int> tokens(n);
        for(int j=0;j<n;j++)tokens[j]=AUDIO_CODE_BASE+codes[off+j];
        qw3lm_forward(&lm,tokens.data(),n,0,nullptr,nullptr,hidden.data());
        std::copy(last.begin(),last.end(),shifted.begin());
        std::copy_n(hidden.data(),(n-1)*h,shifted.data()+h);
        std::copy_n(hidden.data()+(n-1)*h,h,last.data());
        auto sample_rng=rng;
        sum+=n*update(lm,shifted.data(),codes.data()+off,n,w,rng);
        // Verify the step on the same candidates. This measures fitting, not holdout quality.
        if (std::getenv("SIONI_TRAIN_VERIFY")) after+=n*update(lm,shifted.data(),codes.data()+off,n,w,sample_rng,true);
        sioni_training_progress("learn",off+n,codes.size());
    }
    sioni_training_progress("profile_save");
    if(!write(fs::u8path(next),w))throw std::runtime_error("cannot save checkpoint");
    if (std::getenv("SIONI_TRAIN_VERIFY")) fprintf(stdout,"{\"audio_codes\":%zu,\"steps\":%llu,\"loss_before\":%.7f,\"loss_after\":%.7f}\n",codes.size(),(unsigned long long)w.steps,sum/codes.size(),after/codes.size());
}
int main(int argc,char** argv){
    if(argc!=6){fprintf(stderr,"ace-learn MODEL.gguf ANALYSIS.json PREVIOUS|- NEXT DEVICE\n");return 2;}
    try {run(argv[1],argv[2],argv[3],argv[4],argv[5]);return 0;}
    catch(const std::exception& e){fprintf(stderr,"[Sioni Music LM] %s\n",e.what());return 1;}
}
