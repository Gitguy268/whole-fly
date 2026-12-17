#!/bin/sh
# Compiles the brain engine. Needs Emscripten.
cd "$(dirname "$0")" && emcc -O3 -msimd128 -ffast-math lif.c -o ../web/lib/lif.js -sMODULARIZE -sEXPORT_ES6 -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=1GB -sINITIAL_MEMORY=96MB -sENVIRONMENT=node,web,worker -sEXPORTED_FUNCTIONS=_alloc,_init,_reset,_inputs,_spikes,_step -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAPF32,HEAPU32
