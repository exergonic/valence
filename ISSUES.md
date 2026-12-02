VALENCE

Bugs and Improvements, Thoughts etc.

Bugs: 
 - [x] clicking a donation in the "Donations, E(2)" menu makes the menu scroll back to the top. 
       (the table keeps its scroll through the redraw a click makes)
 - [x] clicking a donation in the "Donations, E(2)" menu in Localized Orbitals view highlights both orbitals, but makes them both "anchors" so that not only are the orbitals involved in the interaction highlighted, but also any orbitals interaction with those two are also highlighted. 
       (an entry's pair is marked alone; click an orbital in the list for the rest of the anchor's)
 - [x] burst apart norbornene from the JSME drawing to "Build locally with GFN2-xTB". GFN2-xTB optimizes the pubchem structure correctly, so must be the atom places of the 3D builder. Look into orientation of hydrogens. 
 - [x] "Skip Pubchem" currently under Structure view ought to be nearly a JSME option bc it controls how the JSME 2D structure rendered. at least, it ought not be on the left?
 - [x] Closing left-hand side leaves a "gap" in the 3D display area in which the molecule is not diplayed.
       The molecule is shifted to the left, but the hover tip is still triggered in the old area. it's as
       though the scene doesn't recognize the removal of the left panel. The right panel hides correctly.
       (the canvas was resized only on a window resize event, which the inspector fold faked and the
       sketcher dock did not; it now follows its container's box with a ResizeObserver)

Visualization (improvement)
- [x] E(2) readout needs to be a sortable table, sortable by every field: orbital from, orbital to, energy. Similarly, a way to gather all of the interactions about an atom easily. in this instance, wanted all of the interactions involving sulfur in cyclohexanethiol to investigate relatioon between E(2) values orbital interactions for equatorial vs axial positions.
      (sortable columns; click an atom for its donations, shift-click for both; Copy with the gap and coupling)
- [x] bring absolute energy values into G-buildup table in Thermo view. Need them for easier comparisons across conformers. have them on the same line as contractions definition, as with the electronic energy: "E 0.00 (next line) electronic energy, -xxx.xxxxxxxx"
- [x] do not need "Atoms and Bonds" checkbox on every view. Taking up precious vertical space. 
      (gone: the view decides — VSEPR without atoms, the rest with; a metal complex always shows them)
- [x] In both orbital views, "element+number" should be default label. 
- [x] if orbitals are selected, and the view changes, let those orbitals remain selected should the view return to that orbital view. i.e. I select the σ* C-Br and two antiperiplanar σ C-H orbitals of an alkyl halide; i return to the "Structure" view ; I then go back to the Localized MO view -> I expect those three orbitals to still be selected. 
      (kept per view, by name, through a turned bond or a new structure of the same drawing)
- [x] on smaller screens, the vibrations list in Thermo view aren't visible at all. Perhaps collapse the Free Energy into a Summary that can be expanded, only seeing E, U, H, and G until expanded. Also, have totals inline, instead of in separate "Totals" column. 
      (the ledger folds to E, U, H, G; the hartrees sit beside U, H and G, the Totals fold gone)

- [x] "Projector" mode where the right hand side becomes much larger, like in `molarmass` project. 
      (A+ under Settings, or P: the inspector, header, card, view tabs and tooltip at 140%)
- [x] hover tip in Thermo view -> info on particular vibration being displayed. contribution to terms, etc. 
- [x] E(2) under a button in Lewis Structure view? 
- [x] Clean up the right hand panel. "Info" under a button?

Thoughts:
- [ ] Clicking the valence logo from within the app should open another tab ? 
- [x] better way to collect E(2) relationships. perhaps, all those associated with a particular atom. Case point: was wanting to see how all the E(2) interactions differ in axial vs equatiorial SH for cyclohexanethiol. difficult to collect manually.
- [ ] hybridization/geometry of radicals. ethylene radical is bent geometry? in any case, open question
       as to the hybridization of a radical: students expect a loss of p in hybridization, e.g. sp3 C in
       methane becomes sp2 planar. ethylene radical is bent geometry under GNF2 optimization, but VSEPR view kept its sp hybridization. 
- [ ] in Thermo, more partition functions, with total partition function as product? Similarly, breakdown of total Q similar to entropy and heat capacity? 
- [ ] symmetry elements in Structure view?  planes of symmetry that result in chemical/NMR equivalence. 
- [ ] methyl vinyl ketone conjugate base lesson. sp3 α-C enolized appropriately. comparing to sp2 α-C, the anion did not take expected geometry. expected anionic lone pair to be perpendicular to the plane of the π system created by the neutral mvk. 
- [ ] something between a rigid dihedral scan and a fully relaxed one? What if we allowed only certain bonds, angles, dihedrals to relax as a result of the rotation. i.e. those directly attached to the atoms in the bond that is being turned. 
- [ ] ωB97x-D in the next build? see `spec-draft.md`
- [ ] able to detect localhost and enable more processors? needs second OSS build with pthread enabled.
- [ ] way to store sessions and reload them later? prepare presentation with specific molecules and its results already computed; no need to recompute in front of audience in classroom/presentation environments. sdf file good enough?  
- [ ] why not seeing expected Lewis structure donations? Gauche effect, etc? Wrong ΔE's? Also, LP donating into an adjacent bond's own σ*? Seems a bit much ... (i don't even remember what structure prompted this entry. ugh.) 
- [ ] better export to ORCA? 
- [ ] rudimentary 3D builder? alternative: edit an already existing 3D struture? have user build simple central structure from 2D, expand area of interest in manner particular to structure. e.g. build from a tetrahedral center using methane as starting structure. the selection within the JSME panel could also serve as 3D selection. 
- [ ] Test the partial-bond cut (Wiberg 0.1) on more halonium ions near the line: other α-methylstyrene / stilbene / 4-methoxystyrene bromonium ions, chloronium and iodonium analogues — each against the xtb oracle on lenovo. So far: 2-phenylbut-2-ene 0.20 (partial), 1,1-diphenylethylene 0.085 (came apart). And the 1,3 ring-closure cut (Wiberg 0.75): diborane's B···B 0.55 (not a new bond), the 2-bromoethyl cation's C2···Br 0.86 (closed) — try cyclopropylcarbinyl and 2-norbornyl cations, chloronium/iodonium closures.
- [ ] Move the OCC pin from 5644eaf to the v0.9.6 tag once it is released.
- [ ] `occ` is 0.9.6? `Bump version to 0.9.6` on a commit message.
- [ ] way to import XYZ or SDF/MOL into Valence. What if user has a structure they want to give the "Valence treatment"?
- [ ] JSME changes charges when an example is drawn into the sketcher: 
      it reads Ni²⁺ and its Cl⁻ / C⁻ ligands neutral (charges it refuses), and imposes B⁻ and H⁺ on diborane's four-bonded B and bridging H. For now `drawInSketcher` puts each such atom in as an X atom with the example's charge ("[Ni+2]", "[Cl-]", neutral "[B]") — it reads back right, but the X atoms lay out unevenly (Ni(CN)₄²⁻). Look again: a cleaner way to draw metal complexes and 3c-2e bridges in JSME? (2026-10-29)
- [ ] why no "Donations" in Pipek-Mezey explanation.
- [x] similarly "held" molecules refusing the "Thermo" view. 
- [x] any way to improve ESP surface? especially those of halogens. recent teaching moments included the "σ-hole" of the halogens, but that doesn't appear in the GFN2 potential surface. 
      tested and the "held" structure holds until the "View GFN2-xTB" button is pressed. then the Thermo
      view opens as expected. 
- [x] XYZ exports ought to have charge and multiplicity in the comment line.
