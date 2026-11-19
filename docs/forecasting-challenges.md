# Why Wasatch snow is hard to forecast

Research notes for Snowcast, compiled November 2026. Most sources were read in full; the
exceptions are listed at the end. Ranked by how much each likely matters for a weekly SWE
forecast at our five resorts.

## 1. Models smooth the terrain and come in too dry up high

Model grid boxes (3–25 km) are wider than Wasatch ridges and canyons, so air is lifted too
gently and too little snow falls at high sites.

- Alta-Collins, 2019-20 to 2022-23: GFS 12-h forecasts 33% below observed water, HRRR (3 km)
  29% below. Most of the shortfall came from a few big storms. Example: Feb 5–7, 2020,
  139.7 mm observed vs 79.9 mm (GFS) and 58.7 mm (HRRR).
- Western US: global models (GFS, ECMWF HRES) are too wet in lowlands and neutral to dry in the
  mountains. HRES under-forecasts large mountain events the most, which matches our IFS
  deficit (about 0.56 in./week).
- **For Snowcast:** a correction that depends on storm size (multiplicative and larger for big
  weeks) rather than one fixed factor.
- Sources:
  - Pletcher et al. 2024, *Validation of Cool-Season Snowfall Forecasts at a High-Elevation Site
    in Utah's Little Cottonwood Canyon*, WAF 39 — https://repository.library.noaa.gov/view/noaa/67862
  - Gowan, Steenburgh & Schwartz 2018, WAF 33:739–765 — https://repository.library.noaa.gov/view/noaa/48401
  - Caron & Steenburgh, NCEP model upgrades over the western CONUS (manuscript) —
    https://www.inscc.utah.edu/~steenburgh/cstar/papers/WAF-S-19-00225.pdf

## 2. Big storms drive the error, and ensembles are overconfident

- GEFS spread captured only about 30% of upper-quartile SNOTEL events at day 5. Statistical
  downscaling raised that to 56%, but 47% of downscaled upper-quartile day-1 forecasts were
  false alarms.
- **For Snowcast:** check calibration separately for big weeks; consider spread that grows with
  lead time and forecast size.
- Source: Lewis, Steenburgh, Alcott & Rutz 2017, *GEFS Precipitation Forecasts and the
  Implications of Statistical Downscaling over the Western United States*, WAF 32:1007–1028 —
  https://repository.library.noaa.gov/view/noaa/20391

## 3. Wind direction decides which canyon wins

- One 24-h northwest-flow event: Alta 30 in., Brighton 22 in., Park City Mountain 12 in. Alta and
  the top of Jupiter lift are under 5 miles apart. Upper Little Cottonwood sits behind steep
  ridges over 11,000 ft; Park City does better in southwest flow (forecaster quote, KPCW).
- High-resolution models were too dry on western Wasatch slopes and too wet on eastern slopes
  (Gowan et al. 2018). Possibly related to NBM over-forecasting at Brighton (not tested).
- **For Snowcast:** add precipitation-weighted crest-level (700 hPa, about 10,000 ft) wind
  direction, per resort. Likely the most valuable new input.
- Sources:
  - Steenburgh 2021, *Why There's a Huge Snowfall Contrast from Alta to Park City* —
    https://wasatchweatherweenies.blogspot.com/2021/02/why-theres-huge-snowfall-contrast-from.html
  - Steenburgh 2014, *Gaining Perspective on the Central Wasatch* —
    https://wasatchweatherweenies.blogspot.com/2014/08/gaining-perspective-on-central-wasatch.html

## 4. Alta's heaviest snow is often local post-frontal showers

- Extreme Little Cottonwood events come from varied patterns and correlate weakly with moisture
  transport (IVT); in post-frontal northwest flow, intense local snow can occur despite low IVT.
- Nov 2001 "100 inches in 100 hours": post-frontal mountain and lake-effect showers produced
  two-thirds of Alta's water.
- **For Snowcast:** a post-frontal northwest-flow indicator; expect irreducible error at Alta and
  Snowbird, where our biggest misses are.
- Sources:
  - Wasserstein & Steenburgh 2024, *Diverse Characteristics of Extreme Orographic Snowfall Events
    in Little Cottonwood Canyon, Utah*, MWR — https://par.nsf.gov/biblio/10655280
  - Steenburgh 2003, *One Hundred Inches in One Hundred Hours*, WAF 18:1018–1036 —
    https://home.chpc.utah.edu/~u0035056/old_content/oldclass/3000/100inch.pdf

## 5. Great Salt Lake effect: small on average, big in some weeks

- Lake-effect periods supply 8.4% or less of cool-season precipitation in the basin; at the
  Snowbird SNOTEL the mean is 5.1% (1.4–11.6% by season), peaking in Oct–Nov with 700-hPa winds
  from 300–360°.
- **For Snowcast:** an early-season lake-effect flag (northwest flow plus lake-to-700-hPa
  temperature difference).
- Source: Yeager 2012, *Contributions of Lake-Effect Period Precipitation to the Hydroclimate of
  the Great Salt Lake Basin*, MS thesis, U of Utah —
  https://collections.lib.utah.edu/dl_files/76/13/76132ca012375ea1465d06b5d294743049fa29b5.pdf

## 6. SNOTEL "new SWE" is not a perfect truth

- Wind undercatch of solid precipitation often 20–50%; SNOTEL gauge undercatch about 10–15%.
  Pillow SWE often rises faster than gauge precipitation (undercatch, drifting). Pillows can
  bridge on ice layers and may miss rain that drains away; weekly pillow change includes melt.
- SNOTEL point depth differed from the surrounding mean by −77% to +74%.
- **For Snowcast:** flag weeks where gauge and pillow disagree; remember forecasts are for the
  station point, not the whole resort.
- Sources:
  - Rasmussen et al. 2012, *How Well Are We Measuring Snow?*, BAMS —
    https://courses.ems.psu.edu/meteo410/sites/meteo410/files/image/Lesson1/rasmussen12-measuring-snow.pdf
  - Meyer 2012, SNOTEL SWE vs accumulated precipitation (USU Spring Runoff Conference) —
    https://digitalcommons.usu.edu/runoff/2012/AllAbstracts/6/
  - Meromy et al. 2013, *Subgrid variability of SWE at operational snow stations*, Hydrol.
    Processes — https://instaar.colorado.edu/uploads/publications/Meromy_2013_SubgridVariaofSWEatOperSnowStations.pdf

## 7. Snow-to-liquid ratio varies hugely

- Utah average about 14:1. At Alta, Jan 3–12, 2005, it ranged from 5.2 to 35.1. Best single
  predictors: crest-level temperature (R = −0.62) and wind (R = −0.39).
- At Alta, NBM SLR methods have MAE 4.5–7.7 vs 3.7 for a locally trained random forest. Across 14
  western sites, a U of U random forest reaches R² 0.43 (operational methods 0.04–0.23).
- Operational SLR methods can look good on snowfall only because a high-SLR bias offsets the model
  dry bias: fix water and SLR separately.
- **For Snowcast:** don't derive SLR from SNOTEL depth gain; use a temperature-plus-wind
  regression (Veals et al.) if we forecast depth.
- Sources:
  - Alcott & Steenburgh 2010, WAF 25:323–337 (via NWS TA 13-03 —
    https://www.weather.gov/media/wrh/online_publications/TAs/TA1303.pdf, and the U of U press
    release — https://www.eurekalert.org/news-releases/838449)
  - Veals et al. 2025, *Predicting Snow-to-Liquid Ratio in the Mountains of the Western United
    States*, WAF — https://repository.library.noaa.gov/view/noaa/71982

## 8. Depth gain undercounts snowfall because the pack settles

- Example: a 24-in. storm can show only 15 in. of depth gain (NRCS). Our median net depth gain of
  about 7 per inch of water is roughly half Utah's typical SLR, consistent with settlement.
- Sources: NRCS Montana Snow Survey FAQ (excerpt only); Ryan et al. 2008, *Evaluating snow depth
  sensors*, JTECH —
  https://climate.colostate.edu/pdfs/2008JAOT25_5_667-684~Ryan_etal-evaluating_snow_depth_sensors.pdf

## 9. Rain/snow line and station elevation

- Precipitation falls almost entirely as snow at and above 2,600 m in the central Wasatch;
  cool-season water rises from 432 mm at Cottonwood Weir (1,520 m) to 902 mm at Alta (2,655 m).
  Warm storms can bring rain to lower terrain (Park City is most exposed).
- **For Snowcast:** add freezing level (wet-bulb zero height) relative to each station's elevation.
- Sources: Wasserstein & Steenburgh 2024 (above); Wasatch Weather Weenies, Dec 2025 —
  https://wasatchweatherweenies.blogspot.com/2025/12

## Useful U of U products

- weather.utah.edu: ECMWF HRES and AIFS, GFS, HRRR, HRRR-Snow, RRFS and the Utah Snow Ensemble
  (800 m downscaled plumes, SLR and snow level). Little Cottonwood text product:
  http://weather.utah.edu/text/ensgefsdslccforecast.html; lake-effect text:
  http://weather.utah.edu/text/LAKE_EFFECT.txt
- Machine-learning point guidance for Little Cottonwood (machine-readable `.txt` per run), a
  natural benchmark for Alta and Snowbird:
  https://home.chpc.utah.edu/~steenburgh/ml/gfslccforecast.html and
  https://home.chpc.utah.edu/~steenburgh/ml/hrrrlccforecast.html

## Not verified from a primary source

- Alcott & Steenburgh 2010 (paywalled): R values via NWS TA 13-03; the 5.2–35.1 range and 14:1
  average via the U of U press release.
- Caron & Steenburgh: submitted manuscript, not the final version.
- From search excerpts only: the NRCS settlement example, the Dec 2025 wet-bulb numbers, the KPCW
  southwest-flow quote, the Meyer 2012 abstract, and the Utah Snow Ensemble's inputs.
- Nothing specific found from BYU or the Utah Avalanche Center.
