#pragma once
#include <cstdio>
#include <cstdlib>

inline void sioni_training_progress(const char* stage, long long done=0, long long total=0) {
    // Only the background worker opens the progress pipe. A zero total means unknown.
    static const bool enabled = std::getenv("SIONI_TRAINING_PROGRESS") != nullptr;
    if (enabled) {
        std::fprintf(stdout, "SIONI_PROGRESS %s %lld %lld\n", stage, done, total);
        std::fflush(stdout);
    }
}
