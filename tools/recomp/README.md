# Reading the recomp's Board Game Island code

These tools read the C++ that the user's Wii Party recomp translated from the game, one function at a time. They
expect the generated files and `mr001.rel` / `main.dol` staged from `%LOCALAPPDATA%\WiiPartyRecomp` to
`/mnt/user-data/uploads/WiiPartyRecomp/...` (the paths are at the top of each file).

- `rel.py`: parses `mr001.rel` (its sections, and the relocations, to resolve tables of pointers).
- `dol.py`: reads `main.dol` (constants in the main program's data).
- `funcs.py`: splits the module into functions, resolves `g_mr001_bases[k] + off` to strings and constants, and
  writes `mr001.pkl`.
- `pp.py NAME...`: prints a function as compact pseudo code, with the constants and strings it loads resolved.

To find a function, start from a trace line's `caller=` address, or from the module's debug strings
(`TARZAN ACTION`, `SUSPENSION BRIDGE ACTION`, ...). What build 114 read out of it is in `js15/game/realWalk.js`.
