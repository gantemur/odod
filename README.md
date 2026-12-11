# Odod · Одот тэнгэр

Odod is a web application project for celestial visualization and astronomical instruments, with Mongolian and English interfaces. The current viewer uses deterministic synthetic directions and magnitudes for demonstration.

## Run locally

From the repository root, run `python3 -m http.server 3000 --bind 127.0.0.1` and open `http://127.0.0.1:3000/`. The viewer uses ES modules and Canvas 2D. For the numerical tests, run `npm test` with Node.js 20 or later. The viewer and tests require no dependency installation.

Drag the chart to move a point, and use the wheel or two fingers to zoom. Click or tap near a point to show its synthetic ID and horizon coordinates. With the chart focused, use the arrow keys to look in a direction, `+` or `−` to zoom, `Home` to reset, and `A` to toggle All sky.

## Frames and projections

The spherical frame is right-handed east, north, up (ENU). For altitude `h` and azimuth `A` measured from north through east, a unit direction is `(cos(h) sin(A), cos(h) cos(A), sin(h))`. Internal angles are radians. The horizon has up component zero. At the poles, azimuth is undefined and displays as a dash.

For camera forward `f`, right `r`, and up `u`, the frame satisfies `r = f × u`, `u = r × f`, and `r × u = −f`. A proper rotation has columns `(r, u, −f)`. In the view coordinates `(s·r, s·u, s·f)`, the third component is positive toward the view centre. Positive image y points up. Only the viewport mapping flips y for Canvas. At north with up vertical, screen right points east. In the north-up zenith view, east appears at left.

The projections use `θ = atan2(hypot(x, y), z)` and radial distance `ρ(θ)`. Forward and inverse mappings return `null` for invalid inputs or outside the projection domain. The centre maps exactly to the origin.

| Projection | Radius | Angular domain |
| --- | --- | --- |
| Gnomonic | `tan(θ)` | `θ < π/2` |
| Stereographic | `2 tan(θ/2)` | `θ < π` |
| Equidistant | `θ` | `θ < π` |
| Orthographic | `sin(θ)` | `θ ≤ π/2` |
| Equal-area | `2 sin(θ/2)` | `θ < π` |

Orthographic allows roundoff of up to `16 * Number.EPSILON` in the normalized forward coordinate or the inverse radius at the limb. The exact antipode has undefined bearing. Rear rays whose normalized transverse component is within eight machine epsilons of zero also return `null`, accounting for roundoff in the camera transform. Close to it, equidistant and equal-area radii that round to the excluded endpoint are shifted inward by floating-point roundoff. Equal-area inversion loses angular resolution there. The numerical tests measure Euclidean error between unit vectors in the interior and exercise the boundaries separately.

## View and clipping

Field of view is twice the angular radius along the shorter viewport dimension. The normal range starts at 0.05° (3 arcminutes). It ends at 170° for gnomonic, 180° for orthographic, and 340° for the other projections. A projection change keeps the orientation and clamps the angle to the new range. All sky uses an equidistant, north-up zenith view and puts the physical horizon at 86% of the shorter viewport half-size. A second press restores the initial view. Dragging or zooming in All sky returns to the normal view from the fitted scale. Selecting a different projection also leaves All sky.

Drag rotates the frame by the shortest rotation between the two cursor rays, keeping the grabbed point under the pointer. The transported frame can accumulate roll and passes through zenith continuously. A drag with either ray outside the projection uses two stereographic gesture rays. Zoom uses the same rotation to hold a valid anchor in place. If either zoom ray is invalid, orientation stays fixed. The pinch gesture pans by the motion of its midpoint and zooms around it.

The projection, physical horizon and viewport have separate clipping rules. Synthetic points and the altitude/azimuth grid are visible above the horizon. In the normal view, ground has a separate fill, and invalid projection regions have the surrounding background colour. All sky masks the region below the horizon.

The curve module represents great-circle arcs and small circles parametrically. It cuts intervals against the horizon and a projection cap that encloses the viewport. Open limits use a small inward margin. The remaining intervals subdivide to steps of at most 4° with a projected midpoint error target of 0.25 CSS pixels. Chords are clipped to the viewport, and unresolved spans at the subdivision limit are omitted. This is an approximation near the viewport boundary, especially for nearly tangent arcs. Exactly antipodal endpoints require an intermediate direction to specify a great-circle arc.

Canvas uses CSS pixels for the view and a separate backing size with a device pixel ratio capped at 2.5. Rendering runs on demand. The sky/ground fill is sampled into a smaller buffer with a longest side of at most 380 pixels. Curves, points and labels use the full backing resolution.

## Simulation controls and provider

The sky opens paused at **2026-01-01 00:00:00 UTC**, at latitude and longitude 0° with height 0 m. The Time panel accepts a UTC date and time, steps by 15 minutes, jumps to the current UTC instant or plays in either direction at the selected rate. A manual time edit pauses playback. The display updates about every 100 ms during playback using elapsed monotonic time. Between updates the displayed positions are held fixed. At either end of 1900–2100 playback stops. The Observer panel accepts signed decimal degrees, with east-positive longitude wrapped to `[-180°, 180°)`. A dot or comma can be used as the decimal separator. These settings describe the synthetic transform. There is no location lookup.

The toolbar panels sit beside the chart and can be closed with Escape. Escape also exits the full-window layout once the panel is closed. The full-window layout uses the available viewport and its safe-area padding. Select a point on the chart or press Enter to select near the centre. Selection follows the ID when the time, observer or camera changes. Its readout distinguishes points below the horizon from points outside the current view.

A synchronous provider exposes a stable `catalogue` and a method `sample(jdUT, observer, out)`. The observer supplies `latDeg`, `lonDeg` and finite `heightM` in metres. Catalogue entries have a unique string `id`, finite visual `magnitude` and optional `name` and CSS `colour`; the same order is used for every sample. The app owns and reuses `out`, a `Float64Array` of length three times the catalogue size. A sample returns `{ directions: out }` after filling consecutive geometric ENU unit vectors. Consumers must copy the data to retain a past snapshot. The optional `bodies` array is sampled separately. Each body has a unique string `id` disjoint from point IDs, a geometric ENU unit `direction`, and `angularRadiusDeg` (from `0.000001°` through `89.999999°`). `magnitude`, `phaseAngleDeg`, `illuminatedFraction`, `brightLimb` and `distance` may be absent or null. `brightLimb` is a unit ENU vector perpendicular to the direction and pointing toward the bright side. `distance` is positive in a single consistent unit within the snapshot and controls painter order. Equal or unspecified distances preserve provider order, with unspecified distances behind known distances. The app validates and copies body directions and tangents so the provider can reuse its body records. Body magnitude is independent of point styling.

The synthetic provider uses fictitious fixed axes, with x at the reference meridian, y at 90° east and z at the north pole. At the reference instant and observer, `(x, y, z)` maps to `(y, z, x)` in ENU. The synthetic rotation advances one turn per 30 simulated hours and adds east longitude before applying the latitude change of basis. Height has no effect on these directions. UTC form values are converted uniformly using `JD = 2440587.5 + milliseconds_since_1970 / 86400000`. This demonstration uses no leap-second corrections or physical ephemerides.

The background caches inverse rays and their validity at the CSS sample grid. The key contains the projection, scale, viewport and centre. Device pixel ratio changes only the backing size. Camera orientation and the All sky horizon mask are applied when painting by taking the dot product of each ray with the camera axes' up components. A paused view draws on demand, and a change to camera alone leaves the provider snapshot intact.

## Extended bodies

Choose a fixture in the Bodies panel to select it, centre it in the existing orientation, or zoom to a field about 1.8 times its diameter. Fully below-horizon objects remain selectable, and their navigation actions are disabled. The fixtures include a 0.25° radius self-luminous source and two smaller reflective bodies. Their artificial phases evolve with time and their geometric vectors rotate with the same synthetic frame as the point catalogue. Time controls include 1× playback.

The visible angular support is the spherical cap at angular separation at most the supplied radius. Each sample independently inverts the chosen projection and checks the physical horizon and cap. The renderer rasterizes a conservative rectangle around the projected cap, with a maximum sample side of 384 and extra subsamples along observed edges. Small discs normally use backing-pixel samples. Larger discs use a resampled bitmap, so sub-cell detail is approximate. The horizon and projection limits also clip partially visible discs whose centres are offscreen or below the horizon. An enlarged hollow diamond marks a small, fully visible disc. The diamond can be picked as an aid. Only actual cap samples produce an opaque silhouette and cover points. Nearer bodies paint over farther bodies. The renderer treats stars as infinitely distant and uses centre distance for whole-body ordering.

For a reflective sphere, the model places its centre at unit distance and uses radius `R = sin(angularRadius)`. Each observer ray intersects the front surface, whose normal is tested against parallel light from `-cos(phaseAngle) direction + sin(phaseAngle) brightLimb`. Phase angle 0° is full and 180° is new. The sign is evaluated using cross products and tangent components to avoid subtracting nearly equal unit vectors. `illuminatedFraction` is the conventional `(1 + cos(phaseAngle)) / 2` value for an infinitesimal apparent disc. It describes the readout and is not a claim about the exact projected area of a large cap. A self-luminous body is uniformly bright and supplies no reflective phase. If intermediate phase geometry is incomplete, the disc uses a neutral fill rather than an assumed bright-limb direction. All directions are geometric.

## Sky layers and catalogue

The View panel switches the horizon grid, figure lines, names, star colours, mock equatorial grid and mock tilted plane independently. The horizon grid, figure lines and names start on. Limiting magnitude keeps stars at or below the selected number. The filter leaves figures and extended bodies visible and preserves a selected ID. The figure labels use visible anchors. Screen placement gives cardinals and selected stars priority, then group names, then named stars in brightness order. Text uses the first of four positions with enough room on screen and no collision. Suppressed labels remain available in the catalogue when they name a point. Point radii and colours are visual symbols. Missing or nonfinite B–V uses a neutral colour in the demonstration palette.

Find searches star and body IDs and names. It also matches names in the other interface language and shows at most ten results. Exact IDs outrank exact names, followed by prefix and substring matches. Result status follows the current time, observer, view and magnitude filter. Centring changes the camera and leaves the observer and clock alone. Below-horizon objects can be inspected from the list.

The provider keeps stable point IDs, optional `name` (a string or a language-to-string map) and optional numeric `bv` in its immutable catalogue. An optional immutable `figures` array holds named groups, an optional point ID for the label anchor and pairs of point IDs in `edges`. Missing IDs, self-links and repeated unordered links are ignored. Coincident or antipodal directions produce no arc. Add an explicit intermediate point for an antipodal pair. Figure arcs follow the shorter great-circle path. They are clipped against the geometric horizon, projection domain and viewport, including when the endpoints are outside or filtered. Connectivity describes line figures. Region boundaries would be a separate layer.

Each sample may supply `frames.equatorial` and `frames.tilted`, with three properly oriented orthonormal columns describing the ENU images of the reference x, y and z axes. These directions rotate the grid curves and leave camera and point coordinates in geometric ENU. In the synthetic provider the first frame uses the existing fictitious inertial basis. The second frame tilts that basis 31° about its positive x axis. Both grids depict demonstration geometry. An astronomical provider would supply the appropriate orientation for each explicitly identified frame. A frame rotation alone supplies no precession corrections to catalogue objects, aberration, parallax or refraction.
