# Terra Intelligence Sample Data

Only tiny reproducible demonstration fixtures belong in this directory.
Full Demo Mode surveys are deterministically generated at runtime from `terra_core.synth.generate_synthetic_survey(seed=42)` (or any integer seed), producing:
- 48x48x60 HSI reflectance cube (400–2500 nm)
- 11 GPR B-scan survey lines @ 400 MHz
- Co-registered terrain DEM
- Planted ground-truth target catalogue (marked `SYNTHETIC`)
