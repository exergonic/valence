# occjs — the vendored quantum-chemistry engine

The JavaScript/WebAssembly bindings (`occjs` target) of OCC, holding the three
methods Valence uses in one file (since 2026-12-26; before, Hartree–Fock was a
second engine, `vendor/occ-hf-wasm/`):

- **GFN2-xTB**, OCC's in-tree implementation: the geometry engine of the local
  pipeline, and the single point behind every view;
- **Hartree–Fock/def2-SVP**, a single point run on request
  (`src/geometry/def2-single-point.worker.ts`);
- **ωB97X-D/def2-SVP** (Chai and Head-Gordon, 2008), its Kohn–Sham energy
  without the empirical dispersion, which Valence adds: the same worker's other
  method.

- **Upstream:** <https://github.com/peterspackman/occ>
- **Commit:** `daa085a9aded68d11d127a608179cb9984869a05`, tag **`v0.10.1`**.
  (2026-10-23 to 2026-12-17: `5644eaf`, untagged; before: `826d769`, `v0.9.4`.)
- **Licence:** LGPL-3.0-or-later. OCC is dual-licensed
  `(GPL-3.0-or-later OR LGPL-3.0-or-later)`; Valence takes the **LGPL** branch.
  OCC is © Peter Spackman and contributors; the complete corresponding source is
  the upstream repository at the commit above, plus the modifications
  documented below (LGPL-3 §4 requires that a recipient be able to relink the
  library — rebuild it with these commands and drop the outputs back into this
  directory).

## Producing it

Requires the Emscripten SDK **6.0.10** (exact — same emcc + flags + sources
yields bit-identical wasm across machines; verify with `md5sum`), CMake ≥
3.16 and Ninja. Pinned-commit checkouts: a pristine reference at
`C:/Users/mccan/Code/third-party/occ` (never build in it). Agents rebuild on
this machine in `C:/Users/mccan/Code/occ-0101` — a fresh clone at the pinned
tag with the patches below applied (port with `git apply --3way` and
require the stat to match). `C:/Users/mccan/Code/occ-096` is the patched
5644eaf tree and build the previous vendored engine came from, kept as the
way back. The lenovo checkout
(`~/Code/occ`) is a cold spare; do not build there. Verify patches with `git
diff` against upstream before building.

**1. Clone and check out the pinned commit.**

```bash
git clone https://github.com/peterspackman/occ.git && cd occ
git checkout v0.10.1
```

**2. Prune the bindings in `src/occjs.cpp`.** Register only what the app calls:
a registered binding is *reachable code*, so the linker cannot discard what it
pulls in. The solvent registration alone anchors ~12 MB, so it stays off (the app's only geometry path is gas-phase xTB, and
upstream `XtbCalculator::set_solvent` is a stub that returns false).

```cpp
EMSCRIPTEN_BINDINGS(occ) {
    register_core_bindings();      // Molecule, Mat3N, IVec, logging, threading
    register_xtb_bindings();       // GFN2-xTB — the geometry engine
    register_valence_qm_bindings(); // Hartree–Fock and ωB97X-D (step 3e)
    register_opt_bindings();       // geometry optimiser, TS search, NEB (trimmed — step 3b)
    // register_solvent_bindings(); // COSMO-RS solvents
    // register_qm_bindings();      // register_correlation_bindings();
    // register_dft_bindings();
    // register_isosurface_bindings();  // register_cube_bindings();
    // register_crystal_bindings();     // register_descriptors_bindings();
    // register_dma_bindings();         // register_mults_bindings();
    // register_volume_bindings();      // register_cg_bindings();
    function("setLogFile", &occ::log::set_log_file);
    constant("version", std::string("0.10.1"));
}
```

Only the `core`, `xtb`, `opt` and Valence's own binding sources are compiled — `src/CMakeLists.txt`'s
`JS_BINDING_SOURCES` lists `js/core_bindings.cpp`, `js/xtb_bindings.cpp`,
`js/opt_bindings.cpp` and `js/valence_qm_bindings.cpp` (the rest still link ~0.5 MB of dead glue); the `fromXyzFile`/`fromXyzString` Molecule bindings are
removed (the app builds molecules from atoms); the allocator is emscripten's
default (no `MALLOC=mimalloc`, which costs size for no single-threaded gain) but
in the threaded build (step 3g).

Thread support is removed at the link unless asked for (step 3g). TBB is linked by archive path
(`$<TARGET_FILE:TBB::tbb>`, headers stay available) instead of `TBB::tbb`,
`Threads::Threads` is dropped from `occ_core`, `_subprocess` and
`occ_isosurface`, and `spdlog`'s `Threads::Threads` interface is reduced to
`fmt::fmt` — any `-pthread` on the link forces shared wasm memory, which needs
COOP/COEP headers GitHub Pages does not serve, so without this the module could
not even instantiate there.

**3. Prune `src/js/xtb_bindings.cpp`.** Drop the nine bindings that name types
from the stubbed modules: `fromDimer`, `fromCrystal`, `toCrystal`,
`toWavefunction`, `isPeriodic`, `lattice`, `setKpoints`, `kpoints`,
`updateStructureWithLattice`, plus the `dimer.h`, `crystal.h` and
`wavefunction.h` includes. This app is molecular and only calls `fromMolecule`.

**3b. Trim `src/js/opt_bindings.cpp` to the optimiser.** Upstream also registers
`HessianEvaluator<HartreeFock>` and `HessianEvaluator<DFT>` and the XYZ writer,
which the app never calls and which anchor much code. Delete the `occ/qm/hessians.h`, `occ/qm/hf.h`,
`occ/dft/dft.h` and `occ/io/xyz.h` includes and the `occ::qm`/`occ::dft` using
lines, the two `HessianEvaluator` classes and the `moleculeToXYZ*` functions.
What remains is `GeometryOptimizer` (minima and first-order saddle points),
`NudgedElasticBand`, their settings and the core vibrational helpers.

**3c. Valence's property patch (2026-10-09).** Expose what one SCC already
knows, for the app's bond orders, spin, dipole and orbital pictures:

- The CAMM atomic dipoles (e·bohr) and traceless quadrupoles (e·bohr²,
  6 × N, `[xx xy yy xz yz zz]`, Buckingham's ½(3xᵢxⱼ − r²δᵢⱼ)) at
  convergence: upstream keeps them in `XtbResult` since v0.9.7, as this patch
  used to.
- `xtb_calculator.h/.cpp`: `dipole_moment()` (Σ q_A R_A + Σ dipm_A — xtb's
  "full" dipole), `atomic_dipoles()`, `atomic_quadrupoles()`, `ao_atoms()` and `ao_angular_momenta()`
  (each basis function's atom and l), and `orbital_values(points_bohr,
  coefficients)` — ψ and ∇ψ (4 × N) at the points through OCC's own
  `gto::evaluate_basis`, in blocks of 4096, so no basis convention reaches
  JavaScript; `density_values(points)` (ρ = Σ P_μν φ_μ φ_ν, both spins) and
  `electrostatic_potential(points)` — the exact potential of the SCC's charge
  distribution: each atom's nucleus-plus-core at Z_A = q_A + its Mulliken
  population (so no core count is assumed), less the valence density
  integrated by the engine's `electric_potential_mmd` (fed P/2 as a closed
  shell: OCC's MolecularOrbitals holds one spin channel).
- `xtb_bindings.cpp`: `atomicDipoles`, `atomicQuadrupoles`, `dipoleMoment`, `aoAtoms`,
  `aoAngularMomenta`, `orbitalValues`, `densityValues`, `electrostaticPotential`.

- `src/CMakeLists.txt` exports `getExceptionMessage`, so an engine error can
  be read and not only caught.

**3d. Upstream's fix for T-shaped centres, ahead of its release (2026-12-25).**
`src/opt/coordinates.cpp` is upstream `main`'s, commit `55e824dc2`
(peterspackman/occ#73, fixing Valence's report #72); nothing else in
`src/opt` changed since v0.10.1. At a centre b with three neighbours the
optimiser adds the dihedral b–a–c–d; in ClF₃ the two opposite ligands could be
a and c, b then lay almost on the line a–c, and the optimiser stood still, or
its constructor threw "Symmetric eigendecomposition failed to converge". The
fix takes the neighbours in the order that keeps the bends furthest from a
line, leaves out angles folded shut (O–Li–Li in linear Li₂O), and rebuilds the
coordinates when a bend nears 0° or a bent fragment (HCN) goes straight.
From 2026-12-17 to 2026-12-25 Valence carried its own patch for the first of
these. Drop this step at the first release after v0.10.1 that has the fix.

**3e. Hartree–Fock and ωB97X-D (2026-12-26).** A new file,
`src/js/valence_qm_bindings.cpp`, registers what the app calls of them and
nothing else, under upstream's names where upstream has the function;
upstream's own `qm_bindings.cpp` and `dft_bindings.cpp` also register
gradients, Hessians, external potentials and file formats. Four functions are
Valence's: `AOBasis.orbitalValues(points, coefficients, derivatives)` (ψ, and
with derivatives = 1 its gradient), `AOBasis.aoAtoms` / `aoAngularMomenta` (as
the GFN2 calculator has them), `Wavefunction.electricPotential(points)` (the
exact potential: nuclei less any ECP core, plus electrons) and
`Wavefunction.dipoleMoment()` (each nucleus at Z less its ECP core electrons;
OCC's own `compute_multipoles<1>` counts the full Z, wrong for iodine and
beyond).

**3f. libxc cut to one functional (2026-12-26).** libxc finds its functionals
through six tables, and whatever a table names the linker must keep: with all
of them the engine is 5.15 MB gzip, with ωB97X-D alone 2.1. The patch to
`3rdparty/CMakeLists.txt` rewrites the tables after libxc is fetched and turns
off its second derivatives (`DISABLE_FXC`), which the SCF does not use.
`share/methods/dft_methods.json` then defines `wb97x-d` and nothing else;
another functional needs a line there and one in the tables.

**3g. Threads, as a second build (2026-12-26).** `-DVALENCE_THREADS=ON` compiles
and links with `-pthread`, `MALLOC=mimalloc` (the default allocator's one lock
serialises the grid code) and `PTHREAD_POOL_SIZE=Module.threadPool`. A thread can
start only while the module's own thread is in its event loop, and oneTBB's
workers start one another, so a long first call past about six threads ran on
one, silently. Hence `wakeThreads()`, in this build alone: it returns how many
threads answered, and the app calls it between turns of the loop until all have
(`src/geometry/load-occ.ts`), some 65 ms for 16. The density and the orbitals at
points, serial upstream, are shared out in blocks of 512 points
(`valence_qm_bindings.cpp`, `xtb_calculator.cpp`), in both builds: smaller
blocks are faster on one thread too.

GFN2's Hessian, 6N separate gradients, shares its columns out
(`xtb_calculator.cpp`, `compute_hessian_numerical`), in both builds. Each task
has a calculator of its own, with the parameters copied: a thread cannot read
their file while the module's own thread is busy. Every displaced SCC starts from
the undisplaced charges, not its neighbour's, so the matrix is the same on any
number of threads; it is within 2 × 10⁻⁵ Eh/bohr² of upstream's.

The complete set of source modifications — steps 2–3g — is
`occ-valence.patch` in this directory (`git diff` of the build tree against
the pinned commit, `share/` excluded but for `share/methods`; `git add -N` the
new files first): `git apply occ-valence.patch` on a
fresh clone reproduces the tree, then steps 4–5.

**4. Move aside the unread `share/` data** (the `--preload-file share@/` link
packs the whole tree, so absent files simply don't ship): `share/basis` but
for `share/basis/def2-svp.json`, `share/dftd3` (read only by the D3 loader —
GFN2 uses D4) and `share/sgdata.json` (crystal space-group data).

**5. Configure and build.**

```bash
emcmake cmake . -Bwasm -DCMAKE_BUILD_TYPE=Release -DUSE_OPENMP=OFF -GNinja \
  -DENABLE_JS_BINDINGS=ON -DUSE_SYSTEM_EIGEN=OFF -DWITH_LUA_BINDINGS=OFF \
  -DCMAKE_CXX_SCAN_FOR_MODULES=OFF -DBUILD_TESTING=OFF \
  -DCMAKE_CXX_FLAGS="-msimd128 -include cstdlib" \
  -DCMAKE_C_FLAGS="-msimd128"
cmake --build wasm --target occjs
```

For the threaded build, the same with `-Bwasm-mt` and `-DVALENCE_THREADS=ON`; its
`occjs.js` and `occjs.wasm` go in `threads/`, and its `occjs.data` is the same
file. Rebuild both whenever the source changes. (To spare the downloads, point
each `-DCPM_<name>_SOURCE` at the first build's `wasm/_deps/<name>-src`.)

Two deliberate deviations from upstream's own `scripts/build_wasm.sh`, beyond the
patches above:

1. `-DWITH_LUA_BINDINGS=OFF -DBUILD_TESTING=OFF` — Valence binds neither the Lua
   interface nor OCC's test suite.
2. `-include cstdlib` on the **C++ flags only**. Current Emscripten libc++ no
   longer pulls `<cstdlib>` in transitively and fmt fails with
   `use of undeclared identifier 'free'`. It must *not* go on `CMAKE_C_FLAGS`:
   `cstdlib` is a C++ header, so C sources (gau2grid) fail to compile with it.

`-DWITH_UNITY_BUILD=ON` does **not** work: unity builds concatenate
`src/disp/d3.cpp` and `d4.cpp` into one translation unit and their file-scope
`constexpr` symbols (`MAX_REF`, `reference_data`, `CnResult`, …) collide. Leave
unity off, which is upstream's default.

**Building on Windows (BEAST_MACHINE).** emsdk lives at `C:/Users/mccan/emsdk`;
activate per-shell (`source C:/Users/mccan/emsdk/emsdk_env.sh` works in
git-bash — never `--permanent`). Invoke `emcc`/`emcmake` through that env,
never bare `gcc`: Strawberry Perl's toolchain shadows it and would compile
natively. Quote `LINK_FLAGS` strings with CMake-escaped doubles (`\"`) —
cmd.exe passes single quotes literally and configure dies. Build with `-j6`
(16 GB RAM); a full build takes ~15–20 min. `C:/Strawberry` also ships a
fallback gcc/g++/gfortran, only needed if a step ever requires a native
compiler (none does today).

## Contents

`occjs.wasm` (the engine), `occjs.js` (the emscripten glue) and `occjs.data`
(the preloaded `share/` tree, mounted at `/`). Only the `occjs` target is
built. `threads/` holds the same engine with threads, for a page that may share
memory between them: one served with COOP and COEP headers, as Cloudflare does
and GitHub Pages cannot. A browser downloads one or the other.

Registered bindings: `core` (Molecule, Mat3N, IVec, logging, threading),
`xtb` (the GFN2 engine), a trimmed `opt` (the optimiser the app
optimises with — step 3b) and Valence's own for Hartree–Fock and ωB97X-D
(step 3e). Everything else upstream registers — solvent/COSMO-RS, crystals
and the rest — stays commented out; uncomment a
line to restore that capability (rebuild required). The preloaded data is the
GFN2 parameters (`share/xtb`), the D4 tables (`share/dftd4`), def2-SVP
(`share/basis`), the functional's definition (`share/methods`), COSMO/SMD data
(`share/solvent`, kept for a future solvation path) and small tables.

| file | raw | gzip | md5 |
|---|---|---|---|
| `occjs.wasm` | 8.23 MB | 1.97 MB | `f5660651b85e45e68e92fb9b00c0f081` |
| `occjs.data` | 0.57 MB | 0.11 MB | `8327cc219e875c83236cc0061abe2193` |
| `occjs.js` | 0.14 MB | 0.03 MB | `6149030fef98f5f27075944c63342b4b` |
| `threads/occjs.wasm` | 8.47 MB | 2.08 MB | `7b85a0608fc00f787f761b2a526386af` |
| `threads/occjs.js` | 0.16 MB | 0.04 MB | `e40b1013ce49f2df34b1e75f196332e2` |

About **2.1 MB gzip** in total, either way, loaded at startup. The two engines before it came to 2.8 MB, 1.3 of them at startup.

## Verification

Checked against the Fortran xTB oracle (`xtb --gfn 2`) on identical geometries,
and by the app's own oracle-pinned test (`tests/gfn2.test.ts`):

| quantity | this build | oracle |
|---|---|---|
| water total energy | −5.070324844258 Eh | −5.070325081194 Eh |
| PCl5 total energy | −25.3865870766 Eh | −25.3865883312 Eh |
| PCl5 P–Cl axial (after optimisation) | 2.1557 Å | 2.1556 Å |
| PCl5 P–Cl equatorial | 2.0269 Å | 2.0271 Å |

Agreement is under 10⁻³ kcal/mol on energies and within 0.0002 Å on optimised
bond lengths. Successive trims return bit-identical numbers (16 digits on the
water and PCl5 optimisations), and the full test suite passes. A rebuild from
identical inputs is expected bit-identical too — confirm a fresh build with
`md5sum` against the vendored bytes before swapping it in.

The Berny-enabled build (2026-10-05; `occjs.wasm` md5
`f84f0dd331d69f4e3fd6ad7ca8e2a421`) adds bindings only — the GFN2 engine is
the same code, and the oracle-pinned tests pass unchanged on it.

The property build (2026-10-09, step 3c; `occjs.wasm` md5
`6f7539346123a0b8374e8e518acaab3f`), against the oracle on identical
geometries:

| | this build | oracle |
|---|---|---|
| water full dipole | 2.279 D (z −0.897 e·bohr) | 2.278 D (−0.896) |
| formaldehyde full dipole | 2.415 D | 2.411 D |
| formaldehyde Wiberg C=O / C–H | 2.012 / 0.945 | 2.012 / 0.945 |
| formaldehyde HOMO / LUMO | −11.560 / −8.056 eV | −11.572 / −8.066 eV |

`orbitalValues` of the formaldehyde HOMO integrates to 1.0000 on a 0.2-bohr
grid (216 000 points, ~40 ms), and its analytic gradient matches a finite
difference to 1e-5.

With the quadrupoles (2026-10-09; `occjs.wasm` md5
`cabaf1c2d977f26d89f7763e1a95e633`, +59 bytes gzip): the charges' quadrupole
plus the atomic dipoles' plus Σ `atomicQuadrupoles` reproduces xtb's printed
"full" molecular quadrupole (about the coordinate origin) to 0.003 e·bohr²
for water and formaldehyde — which pins the order and the ½(3xᵢxⱼ − r²δᵢⱼ)
convention.

With the density and the exact potential (2026-10-09; `occjs.wasm` md5
`2ff3708c837b5628d53a740f1c8fb5d9`, +152 KiB gzip — the potential integrals):
the density integrates to the valence electron count (water 7.999, pyridine
and benzene 30.000 on a 0.25-bohr grid), and the exact potential equals the
charges + atomic dipoles + quadrupoles sum at 8 and 15 Å (water to 4
decimals in e/Å) while parting from it near the atoms, where the clouds
overlap (pyridine 2.5 Å past the N: −108 exact against −159 kcal/mol/e from
the multipoles). 20 000 points: 35 ms for water, 0.6 s for benzene.

### The 5644eaf build (2026-10-23)

`occjs.wasm` md5 `2650b3a51a9d2e43a0b17ea7b86babbc`, `occjs.js`
`38aa21079103bc5ab3c1a897c409ab73`; `occjs.data` unchanged
(`85dca9fb9e8fb2377fe012acce6cc44e` — upstream's `share/` did not change).
The Valence patch applied to the new commit with `git apply --3way`, every
file clean; the regenerated `occ-valence.patch` differs from the v0.9.4 one
in hunk offsets only.

The point of it: D4 is now self-consistent, so the analytic gradient is the
derivative of the energy. Largest |analytic − numerical| component (h = 10⁻³
bohr), and the single point against the oracle on identical geometries:

| | gradient, v0.9.4 | gradient, 5644eaf | E 5644eaf − xtb |
|---|---|---|---|
| water | 9.3e-6 | 1.4e-7 | +0.22 µEh |
| cyclopropenyl anion | 4.6e-4 | 2.3e-7 | +0.36 µEh (was +6.8) |
| pyridine | 9.8e-5 | 2.0e-7 | +0.71 µEh (was +3.1) |
| phenol | 2.5e-4 | 3.1e-7 | +0.88 µEh (was +4.1) |
| PCl₅ | 7.3e-7 | 8.9e-8 | +1.1 µEh (unchanged) |
| 2-phenylbut-2-ene + Br⁺ | 2.0e-4 | 3.2e-7 | +1.4 µEh (was +9.0) |
| 1,1-diphenylethylene + Br⁺ | 1.7e-4 | 2.7e-7 | +1.8 µEh (was +13) |

Water's single point is now −5.070324858 Eh (oracle −5.070325081194). At
the app's optimised structures the charges move by about 0.001 e (benzene
±0.0298 → ±0.0287), dipoles by under 0.01 D, and geometries, NaOH's bend
(155.6°) and water's vibrations (1540, 3642, 3650 cm⁻¹) not at all at the
precision AGENTS.md quotes them. The full suite passes unchanged.

### The v0.10.1 build (2026-12-17)

`occjs.wasm` md5 `4e166aca8d3619171a8b70c32bca9e8c` (2026-12-25, with
upstream's step 3d; `50bc7832…` had Valence's own, and the first build,
`c9496d63…`, neither), `occjs.js`
`2e2f934c83f8cb5e44a505695dbf5943`, `occjs.data`
`e180f66e9c23d321a92e557152f55f0d`.

The point of it: upstream replaced Berny with an optimiser on geomeTRIC's
scheme, which has linear bends (Valence had patched them into Berny for two
days), a saddle-point search and a nudged elastic band. GFN2 itself is
unchanged. Through the app's pipeline on 85 molecules (the 32 examples, 41
JSME sketches, linear chains, floppy chains) both optimisers converge on every
one; 80 agree within 0.02 kcal/mol, and the other five settle an OH, NH₂ or
CH₃ in another rotamer, each a minimum. 1,196 steps in 52 s against
Berny's 935 in 49 s: its gate is tighter. That set had the finished examples
and no VSEPR shape built from a flat sketch, and so missed step 3d's fault.
With it, 112 molecules, 39 of them such shapes: all converge, 107 agree (the
other five are the rotamers above), in 49 s against Berny's 164. Berny had
been slow on T-shapes too (IF₃ 28 s, now 0.1 s).

Upstream's step 3d against Valence's own, on 141 molecules (those shapes, the
examples, the sketches, linear oxides and halides, and Li₂O, Na₂O, K₂O, Cs₂O
and HCN started 0, 3, 13 and 40° from a line): both converge on every one, to
the same energies within 0.02 kcal/mol; 1,597 steps in 56 s against 1,624 in
69 s.

The wasm is 1.5 MB larger (+310 KB gzip). Upstream now compiles everything
with `-fexceptions`, so an error inside the library is caught instead of
aborting the module; that is the likely cause, not measured.

### The one engine (2026-12-26)

GFN2-xTB, Hartree–Fock and ωB97X-D in one file. HF moved from OCC 5644eaf to
v0.10.1 with it. Against the two engines it replaces, on water, formamide and
butadiene: GFN2's energies and gradients are the same to the last digit, HF's
energies to 10⁻⁹ Eh, its CHELPG charges to 2 × 10⁻⁶ e; HF takes the same time,
and GFN2 the same within a few per cent (butadiene's gradient 3.4–3.7 ms before,
3.5–3.9 after). A clean checkout built by this recipe gives the same bytes.

Hartree–Fock/def2-SVP against ORCA 6.1.1 (`NoRIJCOSX TightSCF`), on identical
geometries — `tests/hartree-fock.test.ts` holds every energy to 10⁻⁶ Eh and
every dipole to 10⁻³ e·bohr: water, formaldehyde, HI (the def2 ECP on I), Br₂
and triplet O₂ among them. CHELPG charges differ from ORCA's by up to 0.05 e:
CHELPG is defined by its grid and radii, which the two programs choose
differently.

ωB97X-D/def2-SVP against Gaussian 09's, with the dispersion term Valence adds
(`src/chem/dispersion.ts`; `tests/wb97xd.test.ts`): 3 × 10⁻⁶ Eh off for water, 2 × 10⁻⁵ for formamide,
the grids' difference.

## API notes for callers

The bindings are raw embind, and the units are **not** uniform:

- Molecules are built with `new Molecule(IVec, Mat3N)` in **Ångström** (the
  `fromXyzString`/`fromXyzFile` bindings are removed — the app never called
  them).
- `XtbCalculator.updateStructure()` and `.positions()` use **bohr**.
- `.energyAndGradient(numerical, step)` returns a plain `{ energy, gradient }`
  object; the gradient is **Eh/bohr**, indexed `Mat3N.get(coordinate, atom)`.
- `XtbCalculator` has no accessible constructor — instances come from the static
  factory `XtbCalculator.fromMolecule(mol)`, which returns a raw pointer that the
  caller owns (`calc.delete()`). Upstream also binds `.fromDimer()` and
  `.fromCrystal()`; the xtb pruning above removes them.
- `threads/` needs `threadPool` when it is made (the most threads it will be
  asked for), then `setNumThreads(n)` and `wakeThreads()` until it returns n
  (step 3g). The other build has neither thread nor `wakeThreads`.

- **def2 is spherical.** `AOBasis.load` gives Cartesian d and f shells unless
  `setPure(true)` is called — another basis, millihartrees from every other
  program's def2-SVP.
- An open shell's `electronDensity` comes back as every point's α density,
  then every point's β density (2 × points rows).
- The SCF prints its table to stdout: `load-occ.ts` drops `print`.

`src/geometry/gfn2-refine.worker.ts` and `def2-single-point.worker.ts` encode all
of this; read them first.
