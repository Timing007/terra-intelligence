# Terra Intelligence — Scientific Methodology & Physical Models

## 1. Hyperspectral Imaging (HSI) Pipeline
- **Spectral Domain**: 400–2500 nm reflectance cubes with explicit band centers ($\lambda_k$ in nm) and FWHM ($\Delta\lambda_k$ in nm).
- **Bad-Band Flagging**: Automatic flagging of atmospheric water-vapor absorption bands (1340–1450 nm, 1800–1960 nm) and low-SNR edge bands (<420 nm, >2450 nm).
- **Spectral Indices**:
  - **NDVI**: $(\rho_{800} - \rho_{670}) / (\rho_{800} + \rho_{670})$ — vegetation vigor/stress proxy.
  - **NDWI**: $(\rho_{860} - \rho_{1240}) / (\rho_{860} + \rho_{1240})$ — canopy/surface moisture proxy.
  - **Clay Alteration Index (2200 nm)**: $(\rho_{2120} + \rho_{2280}) / (2 \cdot \rho_{2200})$ — disturbed subsoil / kaolinite-illite exposure.
  - **Iron Oxide Ratio**: $\rho_{660} / \rho_{480}$ — oxidized disturbed soil signature.
- **Dimensionality Reduction**: Covariance/correlation PCA and Minimum Noise Fraction (MNF, noise-whitened via spatial shift-difference noise covariance) exposing eigenvalues, cumulative variance ratio (scree plot), and spatial component maps.
- **RX Anomaly Detector (Reed-Xiaoli)**:
  - Global RX: $D_{RX}(\mathbf{x}) = (\mathbf{x} - \boldsymbol{\mu})^T \boldsymbol{\Sigma}^{-1} (\mathbf{x} - \boldsymbol{\mu})$ using regularized covariance $\boldsymbol{\Sigma} + \lambda \mathbf{I}$.
  - Local Dual-Window RX: background mean/covariance estimated from an outer guard annulus around each pixel, suppressing regional soil/vegetation trends.
  - **Explainability**: Per-band Mahalanobis contribution vector $\mathbf{c}_b = z_b (\boldsymbol{\Sigma}^{-1}\mathbf{z})_b$ identifies which wavelengths drove each pixel's spectral anomaly score.

## 2. Ground Penetrating Radar (GPR) Pipeline
- **Units & Physics**: Antenna center frequency $f_c$ (MHz), two-way travel time $t$ (ns), relative dielectric permittivity $\varepsilon_r$, propagation velocity $v = c / \sqrt{\varepsilon_r}$ ($\text{m/ns}$, where $c \approx 0.299792\,\text{m/ns}$), converted depth $z = \frac{1}{2} v (t - t_0)$ (m).
- **Processing Chain (Reversible Stages)**:
  1. **Dewow / DC Offset Removal**: Subtracts low-frequency baseline drift per trace.
  2. **Time-Zero Correction ($t_0$)**: Aligns surface air/ground wave arrival.
  3. **Bandpass Filtering**: Zero-phase Butterworth filter centered around antenna bandwidth $[0.4 f_c, 1.8 f_c]$.
  4. **Background Removal**: Subtracts mean/median horizontal trace to suppress direct-wave ringing and flat horizons.
  5. **SEC Gain**: Spherical and Exponential Compensation $g(t) = (t/t_{ref})^\alpha e^{\beta (t - t_{ref})}$ correcting geometric spreading and attenuation.
  6. **Hilbert Envelope**: $E(x, t) = |s(x, t) + j \mathcal{H}\{s(x, t)\}|$ for reflection amplitude energy.
- **Hyperbola Fitting**: Computes theoretical diffraction moveout curve $t(x) = \sqrt{t_0^2 + 4(x - x_0)^2 / v^2}$ for interactive velocity estimation and anomaly localization.
- **Measured vs Interpreted**: Raw and processed radargrams carry `MEASURED` / `DERIVED` badges; automated reflection-energy anomaly polygons and hyperbola picks carry dashed borders and `INFERRED` badges.

## 3. Multimodal Fusion & Uncertainty
- **Co-registration**: Spatial intersection and CRS alignment in EPSG:4326 / local metric UTM grid.
- **Probabilistic Fusion**:
  - Normalized HSI anomaly likelihood $p_{\text{HSI}} \in [0, 1]$ (calibrated via $\chi^2$ / empirical CDF of RX scores) with epistemic uncertainty $u_{\text{HSI}}$ driven by local bad-band ratio and SNR.
  - Normalized GPR anomaly likelihood $p_{\text{GPR}} \in [0, 1]$ (from local envelope energy + coherent diffraction concentration) with uncertainty $u_{\text{GPR}}$ driven by depth attenuation and background clutter variance.
  - **Joint Log-Odds / Reliability-Weighted Fusion**: Weights each modality inversely to its uncertainty variance, producing $p_{\text{fused}}$, combined uncertainty $u_{\text{fused}}$, and **Modality Agreement** $A = 1 - |p_{\text{HSI}} - p_{\text{GPR}}| - \text{penalty if both low}$, differentiating concordant subsurface+surface indicators from single-modality anomalies.

## 4. Synthetic Data Generator (`terra_core.synth`)
- Seeded deterministic generator simulating a 48 m × 48 m test site (1.0 m HSI spatial resolution, 60 spectral bands 400–2500 nm; GPR 400 MHz survey grid with 0.25 m trace spacing and 60 ns time window).
- Plants three physically distinct subsurface features:
  1. **Buried Metallic Utility Pipe** (depth ~1.1 m, diagonal across site): strong positive/ringing Ricker hyperbola, slight trench-moisture surface signature.
  2. **Subsurface Air-Filled Void / Cavity** (depth ~1.6 m, center-east): phase-reversed high-contrast GPR reflection + overlying vegetation chlorophyll red-edge stress & moisture deficit in HSI.
  3. **Disturbed Soil Trench** (depth ~0.7 m, south-west): mild GPR scattering attenuation + exposed clay-mineralogy (2200 nm) and altered soil moisture in HSI.
- **Non-negotiable Rule**: Every artefact generated by `terra_core.synth` carries `origin="synthetic"` and triggers mandatory export watermarks.
