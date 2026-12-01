// Offline, bounded-memory time fitting. The decoder, stretcher and writer live in the studio process.
#define MA_NO_DEVICE_IO
#define MA_NO_ENGINE
#define MA_NO_NODE_GRAPH
#define MA_NO_RESOURCE_MANAGER
#define MA_NO_GENERATION
#define MINIAUDIO_IMPLEMENTATION
#include "vendor/miniaudio.h"
#include "vendor/signalsmith/signalsmith-stretch.h"
#include <vector>
#include <algorithm>
#include <cstdint>
#include <cmath>
#ifdef _WIN32
using PathChar=wchar_t;
#define EXPORT __declspec(dllexport)
#define OPEN_INPUT ma_decoder_init_file_w
#define OPEN_OUTPUT ma_encoder_init_file_w
#else
using PathChar=char;
#define EXPORT __attribute__((visibility("default")))
#define OPEN_INPUT ma_decoder_init_file
#define OPEN_OUTPUT ma_encoder_init_file
#endif
struct Decoder {ma_decoder value{};bool open=false;~Decoder(){if(open)ma_decoder_uninit(&value);}};
struct Encoder {ma_encoder value{};bool open=false;~Encoder(){if(open)ma_encoder_uninit(&value);}};
struct Channels {
    float *data; unsigned channels;
    struct Lane {float *data;unsigned step;float &operator[](int i)const{return data[i*step];}};
    Lane operator[](int channel)const{return {data+channel,channels};}
};
extern "C" EXPORT int SioniFitRecording(const PathChar *from,const PathChar *to,unsigned seconds,bool (*stop)(void*),void *context) noexcept {
    try {
        if(!from||!to||!seconds||seconds>900)return 1;
        Decoder d;const auto dc=ma_decoder_config_init(ma_format_f32,0,0);
        if(OPEN_INPUT(from,&dc,&d.value)!=MA_SUCCESS)return 2;
        d.open=true;const unsigned channels=d.value.outputChannels, rate=d.value.outputSampleRate;
        ma_uint64 source=0;if(!channels||channels>8||rate<8000||rate>192000||ma_decoder_get_length_in_pcm_frames(&d.value,&source)!=MA_SUCCESS||!source)return 3;
        const ma_uint64 target=ma_uint64(rate)*seconds;
        Encoder e;auto ec=ma_encoder_config_init(ma_encoding_format_wav,ma_format_f32,channels,rate);
        if(OPEN_OUTPUT(to,&ec,&e.value)!=MA_SUCCESS)return 4;
        e.open=true;
        signalsmith::stretch::SignalsmithStretch<float> dsp(1);dsp.presetDefault(channels,rate);
        const unsigned block=2048;std::vector<float> in, out;
        auto read=[&](unsigned n,ma_uint64 available){in.assign(size_t(n)*channels,0.f);ma_uint64 count=std::min<ma_uint64>(available,n),got=0; if(count){auto rc=ma_decoder_read_pcm_frames(&d.value,in.data(),count,&got);if((rc!=MA_SUCCESS&&rc!=MA_AT_END)||got!=count)return false;}return true;};
        ma_uint64 skip=dsp.outputLatency(),written=0;
        auto write=[&](unsigned n){ma_uint64 cut=std::min<ma_uint64>(n,skip);skip-=cut;ma_uint64 size=std::min<ma_uint64>(n-cut,target-written),sent=0;if(!size)return true;if(ma_encoder_write_pcm_frames(&e.value,out.data()+cut*channels,size,&sent)!=MA_SUCCESS||sent!=size)return false;written+=sent;return true;};
        const unsigned ahead=dsp.inputLatency();if(!read(ahead,source))return 5;
        dsp.seek(Channels{in.data(),channels},ahead,float(source)/target);
        ma_uint64 consumed=std::min<ma_uint64>(ahead,source),processed=0,produced=0;
        while(processed<source){
            if(stop&&stop(context))return 6;
            const unsigned ni=static_cast<unsigned>(std::min<ma_uint64>(block,source-processed));
            if(!read(ni,source-consumed))return 5;consumed+=std::min<ma_uint64>(ni,source-consumed);
            processed+=ni;const ma_uint64 next=(processed*target)/source;const unsigned no=static_cast<unsigned>(next-produced);
            if(no>rate*10u)return 7;out.assign(size_t(no)*channels,0.f);
            dsp.process(Channels{in.data(),channels},ni,Channels{out.data(),channels},no);
            if(!write(no))return 8;produced=next;
        }
        const unsigned latency=dsp.outputLatency();out.resize(size_t(latency)*channels);dsp.flush(Channels{out.data(),channels},latency);
        return write(latency)&&written==target?0:8;
    } catch(...) {return 9;}
}
