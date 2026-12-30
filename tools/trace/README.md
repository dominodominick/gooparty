# The full trace

Records everything the recompiled game holds and draws, so a new question needs no new recording.

- `full_trace.h`: the recorder (lives in the recomp at `engine/include/wp/full_trace.h`; hooked from main, gx, video, audio and disc `.cpp`).
- `wft.py`: reads `seg_*.wft` files: memory, graphics commands, sound, events, registers and small pictures, frame by frame.
- `full_trace_test.cpp`: writes random memory, and compares what was recorded byte for byte.

On the PC: `bgi-trace-build.bat` once, then `bgi-trace-run.bat`. Recordings go to `D:\trace\<date>\`; the older text log goes to `D:\trace\bgi-trace_<date>.log`.
Files are about 220 MB each and can each be read by themselves. `index.csv` says which file holds which frame.

`dev.h` and `dev_menu.h`: the dev menu that opens next to the game. It picks what every die lands on, switches the game's
own debug mode on (bit 0x08000000 of the flags at 0x802f5d4c), and pauses the recording. Minigames are skipped unless it says otherwise.
