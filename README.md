<div align="center">

# ⚛️ Valence

### Draw a molecule. See its bonding, from Lewis structure to molecular orbitals.

**VSEPR hybrids and lone pairs, partial charges and the electrostatic potential, localized and molecular orbitals, vibrations and free energy: all from one sketch, with a real quantum-chemical calculation behind them, in your browser.**

[![Open the web app](https://img.shields.io/badge/Open_Valence-in_your_browser-7aa7ff?style=for-the-badge&logo=googlechrome&logoColor=white)](https://exergonic.github.io/valence)
&nbsp;
[![Windows](https://img.shields.io/badge/Windows-desktop_app-2f6fe0?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/exergonic/valence/releases)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
![Version](https://img.shields.io/badge/version-1.0.0--beta.2-blue)
![No install](https://img.shields.io/badge/install-none-success)
![Static site](https://img.shields.io/badge/server-none-success)

<br/>

<img src="./doc/screens/hero.jpg" alt="Valence: acrolein sketched on the left, its π* LUMO drawn in 3D, and the ladder of GFN2-xTB orbitals with HOMO and LUMO marked on the right" width="100%"/>

<sub>Acrolein, sketched on the left and built in 3D. Its LUMO is the π* orbital spread over all four atoms of the conjugated system, picked from the ladder of GFN2-xTB orbitals on the right.</sub>

</div>

---

## One molecule, four models of bonding

Valence is built around a single idea: **every model of the chemical bond is a lens, and a student should be able to look through all of them at the same molecule.** Sketch formaldehyde once, then switch views:

<div align="center">
<table>
<tr>
<td align="center" width="25%"><img src="./doc/screens/lesson-1-vsepr.jpg" alt="Formaldehyde in the VSEPR view: sp² hybrids, the oxygen lone pairs, and the unhybridized p orbitals"/></td>
<td align="center" width="25%"><img src="./doc/screens/lesson-2-charge.jpg" alt="Formaldehyde in the Charge Model view: partial charges, the electrostatic potential surface and the dipole"/></td>
<td align="center" width="25%"><img src="./doc/screens/lesson-3-localized.jpg" alt="Formaldehyde in the Localized Orbitals view: the C=O π bond"/></td>
<td align="center" width="25%"><img src="./doc/screens/lesson-4-delocalized.jpg" alt="Formaldehyde in the Delocalized Orbitals view: the π* LUMO with a node between carbon and oxygen"/></td>
</tr>
<tr>
<td align="center" valign="top"><b>VSEPR</b><br/><sub>Count electron domains, choose a hybridization: two sp² centres, oxygen's lone pairs, and the p orbitals left over for π.</sub></td>
<td align="center" valign="top"><b>Charge Model</b><br/><sub>Partial charges, the electrostatic potential and the dipole: oxygen is the electron-rich end.</sub></td>
<td align="center" valign="top"><b>Localized Orbitals</b><br/><sub>The calculated orbitals rearranged into the Lewis picture: here, the C=O π bond, one lobe above the plane and one below.</sub></td>
<td align="center" valign="top"><b>Delocalized Orbitals</b><br/><sub>The canonical molecular orbitals: the π* LUMO, with its node between C and O. Where a nucleophile attacks.</sub></td>
</tr>
</table>
</div>

The bond a student draws as a line in a Lewis structure becomes a pair of orbitals, one bonding and one antibonding. The lone pairs counted in VSEPR become orbitals you can click on. The HOMO and LUMO stop being abbreviations. Valence was made to get a student there in one sitting.

Two more views stand on either side of these four. **Structure**, where the app opens, is the molecule itself, with the tools that act on its shape. **Thermo** sets it vibrating and builds its free energy, step by step.

---

## Ask the molecule a question

<div align="center">
<table>
<tr>
<td width="50%" valign="top"><img src="./doc/screens/tool-turn.jpg" alt="Butane turned to its gauche conformer, with the energy curve for a full turn of the central bond"/><br/><b>How hard is it to turn this bond?</b><br/><sub>Click a bond, then turn it with the slider or by dragging an atom. The curve is GFN2-xTB's energy all the way round: butane's anti, gauche and eclipsed, on one plot.</sub></td>
<td width="50%" valign="top"><img src="./doc/screens/tool-flip.jpg" alt="Methylcyclohexane in a chair, each group marked axial or equatorial, with the energies of both chairs"/><br/><b>Axial or equatorial?</b><br/><sub>Flip a ring between its two chairs, both optimised. Methylcyclohexane prefers its methyl equatorial, by 1.5 kcal/mol here.</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><img src="./doc/screens/tool-donations.jpg" alt="Formamide: the nitrogen lone pair and the C=O π* it donates into, beside the table of donations"/><br/><b>Why is an amide flat?</b><br/><sub>The Donations table ranks every filled-to-empty interaction by its E(2) energy. Formamide's strongest is the nitrogen lone pair into the C=O π*, and a click draws the pair.</sub></td>
<td width="50%" valign="top"><img src="./doc/screens/tool-thermo.jpg" alt="Water in the Thermo view: its three vibrations and the steps from electronic energy to free energy"/><br/><b>Where does G come from?</b><br/><sub>Play each vibration, then follow E to U to H to G, one line at a time, with the entropy and heat capacity split by motion.</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><img src="./doc/screens/tool-symmetry.jpg" alt="Ammonia with its C₃ axis and three mirror planes drawn"/><br/><b>What is its point group?</b><br/><sub>The symmetry elements are listed by kind, as a character table counts them. Pick one and it is drawn through the molecule, in every view.</sub></td>
<td width="50%" valign="top"><img src="./doc/screens/tool-nmr.jpg" alt="Ethyl acetate with its three proton environments marked in three colours"/><br/><b>How many NMR signals?</b><br/><sub>The ¹H and ¹³C environments, marked on the atoms: three for ethyl acetate's protons. Stereocentres and double bonds get their R/S and E/Z beside them.</sub></td>
</tr>
</table>
</div>

---

## The ethos

**Real chemistry, not cartoons.** The orbitals, the charges, the electrostatic potential and the vibrations all come from a quantum-chemical calculation of the molecule on screen, made with [GFN2-xTB](https://doi.org/10.1021/acs.jctc.8b01176). A degenerate pair comes out as the textbook partners, labelled with its Mulliken symmetry (e1g, b2, a′).

**Honest about what it is.** Every method is named where its result appears, along with its limits. Semiempirical is labelled semiempirical. A structure that did not converge says so. A wrong structure is never shown silently: a fetched conformer that doesn't match your sketch is rejected, and an optimisation that broke a bond is set aside.

**The sketch is the specification.** A drawn wedge or hash is honoured through the optimisation. A ring keeps its stereochemistry, and a cis double bond stays cis.

**Clean at first sight, rigorous all the way down.** A view opens with the least a general-chemistry student needs. More is there behind a click, a fold or a hover, and no layer contradicts the one above it.

**Good enough in seconds beats perfect in minutes.** This is a teaching tool, used live in front of a student. Most molecules build in a few seconds, and every optimisation has a 30-second budget.

**It runs on your machine.** Valence is a static web page, and the quantum chemistry runs in WebAssembly in your own browser. The one thing that leaves it is a lookup: a build asks PubChem, then NIH CACTUS, for a 3D structure of your sketch. Tick **Build locally with GFN2-xTB** and nothing is sent.

---

## A gallery

<div align="center">
<table>
<tr>
<td align="center" valign="top" width="33%"><img src="./doc/screens/show-water.jpg" alt="Water in the VSEPR view: sp³ oxygen with its two lone pairs"/><br/><b>Water's lone pairs</b><br/><sub>Four electron domains, two of them lone pairs: sp³ oxygen, and the bent shape that follows.</sub></td>
<td align="center" valign="top" width="33%"><img src="./doc/screens/show-pcl5.jpg" alt="Phosphorus pentachloride as a trigonal bipyramid, in the VSEPR view"/><br/><b>Hypervalent PCl₅</b><br/><sub>A trigonal bipyramid. Built locally, GFN2-xTB makes the axial bonds the longer pair, as they are; a force field gets them backwards.</sub></td>
<td align="center" valign="top" width="33%"><img src="./doc/screens/show-benzene.jpg" alt="One of benzene's degenerate e1g HOMOs"/><br/><b>Benzene's e1g HOMO</b><br/><sub>One of the degenerate pair, symmetry-adapted and labelled by its irreducible representation.</sub></td>
</tr>
<tr>
<td align="center" valign="top"><img src="./doc/screens/show-nicn4.jpg" alt="The empty dx²−y² σ* orbital of tetracyanonickelate"/><br/><b>The empty d<sub>x²−y²</sub> of [Ni(CN)₄]²⁻</b><br/><sub>Square-planar d⁸: the σ* orbital aimed straight at the four ligands is the d orbital left empty.</sub></td>
<td align="center" valign="top"><img src="./doc/screens/show-pyridine.jpg" alt="The nitrogen lone pair of pyridine, in the plane of the ring"/><br/><b>Pyridine's lone pair</b><br/><sub>In the plane of the ring, not part of the aromatic π system, and the reason pyridine is a base.</sub></td>
<td align="center" valign="top"><img src="./doc/screens/show-br2.jpg" alt="Bromine's electrostatic potential from Hartree–Fock, positive at the end of the bond"/><br/><b>The σ-hole of Br₂</b><br/><sub>Positive (blue) at the end of the bond, where a nucleophile approaches. This one needs Hartree–Fock or ωB97X-D: GFN2-xTB gets it backwards, and Valence offers all three.</sub></td>
</tr>
</table>
</div>

---

## What it does

**Sketch anything.** The sketcher is JSME with Valence's own toolbar over it: bonds, chains, rings, charges, radicals, wedges, functional groups, and a periodic table. Or start from one of 32 examples, from methane and benzene to diborane, SF₆, and a pair of nickel complexes that tell the ligand-field story: tetrahedral triplet [NiCl₄]²⁻ beside square-planar singlet [Ni(CN)₄]²⁻.

**Get a real 3D structure.** Valence first asks PubChem, then NIH CACTUS, and accepts a structure only if its bonds, hydrogens and charge match your sketch. Failing both, or whenever you ask, it builds the molecule itself:
- it embeds the sketch in 3D, with every centre in its VSEPR shape, rings in their chairs, and square-planar d⁸ metals;
- it optimises with GFN2-xTB, in a background worker, so the page stays live;
- it checks the result's vibrations, unless that would take your computer more than 2 seconds, so a saddle point is pushed off and re-optimised instead of being called a minimum.

The structure appears lying as you drew it, wedges toward you.

**Work on the structure.** Turn a bond, flip a ring, or measure a distance, angle or dihedral. Choose the spin: radicals, triplet carbenes and open-shell metals are all calculated as such. See the symmetry elements, the NMR environments and the stereodescriptors.

**See the VSEPR picture.** Hybridization comes from counting electron domains in the bond graph, never from measured angles, which are the output of the geometry, not its cause. It covers sp through sp³d², lone pairs that conjugate (the amide N, the phenol O), and ligands bonded to metals. Where a calculated shape departs from the VSEPR one, the app says so.

**See the charges.** The electrostatic potential is the exact one of the calculated density, drawn on its 0.001 au surface, and the dipole is that density's too. The labels are CHELPG charges, fitted to that potential, or CM5 charges, each atom's share of the density. For a second opinion, choose Hartree–Fock or the density functional ωB97X-D, both at def2-SVP: the charges, the potential, the dipole and the localized orbitals all follow.

**See the orbitals.**
- **Localized:** your Lewis structure as orbitals, in the style of NBO: σ, π, lone pair, σ* and π*, each with its energy, its hybrid, and its donations, from GFN2-xTB or, for closed-shell main-group molecules, from Hartree–Fock or ωB97X-D. Pipek–Mezey orbitals are there too, and stand in where the Lewis picture does not reach: metals, open shells, three-centre bonds.
- **Delocalized:** the molecular orbitals of GFN2-xTB, Hartree–Fock or ωB97X-D as a ladder, with the HOMO and LUMO marked and each level's symmetry. Extended Hückel's ladder sits beside them, as the textbook model.
- Any orbital is drawn as a smooth surface with its two phases. Hover over a lobe to see what it is made of.

**See it move.** The Thermo view plays every vibration and builds the ideal-gas enthalpy, entropy and free energy at 298.15 K from them, with each formula a click away. Its electronic energy can be GFN2-xTB's, or a Hartree–Fock or ωB97X-D single point at the same minimum, for comparing isomers.

**Make it look the way you teach.**
- Three themes: Graphite, Steel and Light.
- Projector mode, which enlarges the panels for a class to read.
- Ball-and-stick, stick or space-filling, with four atom styles and four orbital finishes.
- Labels for elements, hybridization, charges, bond orders or spin, and your own notes on the canvas.

**Take it with you.** Export a PNG at 2×, an XYZ, or an SDF that carries what Valence calculated: energy, charges, bond orders, dipole and frontier orbitals, in fields RDKit can read. Save a view to a file, or share it as a link that opens the same scene.

<div align="center">
<table>
<tr>
<td align="center" width="33%"><img src="./doc/screens/theme-graphite.jpg" alt="Phenol's HOMO in the Graphite theme"/><br/><sub><b>Graphite</b></sub></td>
<td align="center" width="33%"><img src="./doc/screens/theme-steel.jpg" alt="Phenol's HOMO in the Steel theme"/><br/><sub><b>Steel</b></sub></td>
<td align="center" width="33%"><img src="./doc/screens/theme-light.jpg" alt="Phenol's HOMO in the Light theme"/><br/><sub><b>Light</b></sub></td>
</tr>
</table>
</div>

---

## What to trust, and how far

GFN2-xTB is a fast semiempirical method. It usually gets shapes right, across most of the periodic table, including hypervalent centres where a force field fails. It is not a substitute for a careful calculation:

- Read its orbital ladder for order and gaps. The empty levels sit low.
- Its vibrations are harmonic, a few per cent from experiment.
- Its E(2) energies are for ranking donations; don't compare their size with NBO's.
- It overstates the energy of a double bond twisted to 90°, and it puts a sugar's two chairs too close together. The app says so where it happens.

---

## Get it

| Platform | Where | |
|---|---|---|
| 🌐 **Web** | [exergonic.github.io/valence](https://exergonic.github.io/valence)<br/>or [valence.thebillywayne.workers.dev](https://valence.thebillywayne.workers.dev/) | The same app at either address, always the latest. Nothing to install; it runs in any modern browser. The second is faster for Hartree–Fock and ωB97X-D: it can use every core of your computer, and GitHub's pages can use only one. |
| 🪟 **Windows** | [Releases](https://github.com/exergonic/valence/releases) | An installer built with Tauri v2: the app in its own window, with no telemetry. The current one, 1.0.0-beta.2 of October 2026, is older than the web app and lacks much of what is shown here. |

### Keyboard

| Key | Does |
|---|---|
| <kbd>Enter</kbd> | Build the 3D model from the sketch |
| <kbd>1</kbd>–<kbd>9</kbd> | Load one of the first nine examples |
| <kbd>R</kbd> | Reset the view |
| <kbd>O</kbd> | Fold or unfold the model panel |
| <kbd>B</kbd> | Fold or unfold the sketcher |
| <kbd>P</kbd> | Projector mode |
| <kbd>Esc</kbd> | Close a dialog or the settings |

---

## Run it yourself

Valence uses [Bun](https://bun.sh):

```bash
bun install
bun run dev
```

Then open `http://localhost:5173/valence/`.

| Task | Command |
|---|---|
| Dev server | `bun run dev` |
| Production build | `bun run build` |
| Preview the build | `bun run preview` |
| Tests (Vitest) | `bun run test` |
| Smoke test, the app end to end (with the dev server running) | `bun run smoke` |
| Typecheck | `bunx tsc --noEmit` |
| Desktop app, dev | `bun run tauri:dev` |
| Desktop app, build | `bun run tauri:build` |

The test suite, over 900 tests, holds the chemistry to outside references:
- GFN2-xTB energies and geometries against the Fortran xtb program;
- the extended-Hückel integrals and orbital energies against YAeHMOP;
- Hartree–Fock energies and dipoles against ORCA;
- CHELPG charges, ωB97X-D energies and the donations E(2) against Gaussian 09 and its NBO 3.1.

---

## How it's built

Vite and TypeScript, vanilla [Three.js](https://threejs.org) for the scene (no framework), [JSME](https://jsme-editor.github.io) as the sketching engine, and [Tauri](https://tauri.app) for the desktop build.

```text
sketch (JSME) ─► PubChem ─► CACTUS ─► local: embed ─► GFN2-xTB optimisation
                     └──── each result checked against the sketch ────┘
                                          │
                                  the 3D structure
                                          │
      ┌───────────────────────┬───────────┴───────────┬─────────────────────┐
 bond graph            GFN2-xTB density        GFN2-xTB Hessian      Hartree–Fock
 VSEPR hybrids,        charges, ESP, dipole,   vibrations,           or ωB97X-D, on request
 NMR, R/S, E/Z         orbitals, E(2)          free energy           charges, ESP, E(2)
```

| Where | What |
|---|---|
| `src/mol-parser/` | A small, hand-written MOL-block parser |
| `src/chem/vsepr/` | Electron domains → hybridization, lone-pair and π directions |
| `src/chem/charge-model/` | Partial charges, the dipole, the ESP |
| `src/chem/gfn2-xtb/` | The orbital ladder, normal modes and thermochemistry |
| `src/chem/localized-orbitals/` | Lewis-structure and Pipek–Mezey orbitals, and the E(2) between them |
| `src/chem/extended-huckel/` | The extended-Hückel solver, symmetry labels, orbital surfaces |
| `src/geometry/` | Fetch and validate, the embedder, the GFN2-xTB, Hartree–Fock and ωB97X-D workers, bond turning, ring flips, symmetry |
| `src/render/` | The Three.js scene: atoms, bonds, lobes, orbital surfaces |
| `src/ui/` | Sketcher toolbar, model views and inspector, examples, themes, export |
| `vendor/` | The WebAssembly quantum-chemistry engine, with its build recipe, and mmff94-ts |

The rules the code keeps are in [AGENTS.md](./AGENTS.md); the reasons and measurements behind them are in [NOTES.md](./NOTES.md).

---

## Standing on the shoulders of

- **GFN2-xTB:** C. Bannwarth, S. Ehlert, S. Grimme, *J. Chem. Theory Comput.* **2019**, 15, 1652. [Article](https://doi.org/10.1021/acs.jctc.8b01176).
- **ωB97X-D:** J.-D. Chai, M. Head-Gordon, *Phys. Chem. Chem. Phys.* **2008**, 10, 6615. [Article](https://doi.org/10.1039/b810189b).
- **[OCC](https://github.com/peterspackman/occ)**, Peter Spackman's quantum chemistry library, whose GFN2-xTB, geometry optimiser, Hartree–Fock and ωB97X-D run here as WebAssembly (LGPL-3, vendored in `vendor/occ-wasm/`).
- **Pipek–Mezey localization:** J. Pipek, P. G. Mezey, *J. Chem. Phys.* **1989**, 90, 4916. [Article](https://doi.org/10.1063/1.456588).
- **Quasi-RRHO entropies:** S. Grimme, *Chem. Eur. J.* **2012**, 18, 9955. [Article](https://doi.org/10.1002/chem.201200497).
- **Extended Hückel parameters:** Santiago Alvarez's tables, with the ICON8 set for Si, P, S and Cl, checked against YAeHMOP.
- **JSME**, the molecule editor by Bruno Bienfait and Peter Ertl.
- **[OpenChemLib](https://github.com/cheminfo/openchemlib-js)**, for aromatic bonds, ring conformations, NMR environments and stereodescriptors.
- **PubChem** and **NIH CACTUS**, for 3D structures.
- **mmff94-ts**, the MMFF94 implementation behind the fallback optimiser.

---

## License

Valence is [MIT-licensed](./LICENSE). The OCC engine in `vendor/` is LGPL-3.0-or-later; its README says where the source is and how to rebuild it.

---

## Citation

If Valence helps your teaching or your students, please cite it:

> **Valence v1.0.0-beta.2 — Valence Bond Visualization (2026).**
> McCann, B. W. https://github.com/exergonic/valence
