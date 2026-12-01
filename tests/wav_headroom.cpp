// Build with -ffunction-sections -fdata-sections -Wl,--gc-sections and the pinned audio.cpp headers.
#include "../studio/scripts/desktop/audio-cpp-launcher.cpp"
#include <cassert>
#include <array>
static std::array<float,6> test_samples;
extern "C" audiocpp_status audiocpp_result_audio(const audiocpp_result*,const float**samples,size_t*frames,int*rate,int*channels){*samples=test_samples.data();*frames=3;*rate=44100;*channels=2;return static_cast<audiocpp_status>(0);}
extern "C" const char* audiocpp_last_error(void){return "fixture";}
int main(int argc,char**argv){
    if(argc!=2)return 2;
    for(float level: {1.6f,.6f}) {
        test_samples={level,-level/2,.2f,-.2f,0,.01f};write_wav(argv[1],nullptr);
        std::ifstream input(argv[1],std::ios::binary);input.seekg(44);std::array<int16_t,6> pcm{};input.read(reinterpret_cast<char*>(pcm.data()),sizeof(pcm));assert(input);
        const float gain=std::min(1.0f,.89125094f/level);
        for(size_t i=0;i<pcm.size();++i)assert(std::abs(pcm[i]-std::lround(32767.f*test_samples[i]*gain))<=1);
    }
    test_samples[0]=std::numeric_limits<float>::quiet_NaN();try{write_wav(argv[1],nullptr);return 3;}catch(const std::runtime_error&){}
}
