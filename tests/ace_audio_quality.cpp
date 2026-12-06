// Build against the pinned ACE sources with the Sioni quality patch applied.
#include "audio-io.h"
#include "request.h"
#include <cassert>
#include <limits>

int main() {
    float quiet[] = {.02f, -.03f, .05f, 0.f};
    audio_normalize(quiet, 4, 0);
    assert(quiet[0] == .02f && quiet[1] == -.03f && quiet[2] == .05f && quiet[3] == 0.f);
    float normal[] = {.26f, -.13f};
    audio_normalize(normal, 2, 0);
    assert(std::fabs(normal[0] - .89125094f) < 1e-6f && normal[1] == -.5f*normal[0]);
    float hot[] = {1.5f, -.75f, .375f, std::numeric_limits<float>::quiet_NaN()};
    audio_normalize(hot, 4, 0);
    assert(std::fabs(hot[0] - .89125094f) < 1e-6f);
    assert(hot[1] == -.5f*hot[0] && hot[2] == .25f*hot[0] && hot[3] == 0.f);

    AceRequest initial, restored;
    assert(request_parse_json(&initial,R"({"dcw_scaler":0,"dcw_high_scaler":0})"));
    assert(initial.dcw_explicit);
    assert(request_parse_json(&restored,request_to_json(&initial).c_str()));
    assert(restored.dcw_explicit && restored.dcw_scaler == 0.f);
    assert(request_parse_json(&initial,"{}"));
    assert(!initial.dcw_explicit && initial.peak_clip == 0);
    assert(request_parse_json(&restored,request_to_json(&initial).c_str()));
    assert(!restored.dcw_explicit);
}
