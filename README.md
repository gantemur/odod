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

Field of view is twice the angular radius along the shorter viewport dimension. The normal range starts at 12°. It ends at 170° for gnomonic, 180° for orthographic, and 340° for the other projections. A projection change keeps the orientation and clamps the angle to the new range. All sky uses an equidistant, north-up zenith view and puts the physical horizon at 86% of the shorter viewport half-size. A second press restores the initial view. Dragging or zooming in All sky returns to the normal view from the fitted scale. Selecting a different projection also leaves All sky.

Drag rotates the frame by the shortest rotation between the two cursor rays, keeping the grabbed point under the pointer. The transported frame can accumulate roll and passes through zenith continuously. A drag with either ray outside the projection uses two stereographic gesture rays. Zoom uses the same rotation to hold a valid anchor in place. If either zoom ray is invalid, orientation stays fixed. The pinch gesture pans by the motion of its midpoint and zooms around it.

The projection, physical horizon and viewport have separate clipping rules. Synthetic points and the altitude/azimuth grid are visible above the horizon. In the normal view, ground has a separate fill, and invalid projection regions have the surrounding background colour. All sky masks the region below the horizon.

The curve module represents great-circle arcs and small circles parametrically. It cuts intervals against the horizon and a projection cap that encloses the viewport. Open limits use a small inward margin. The remaining intervals subdivide to steps of at most 4° with a projected midpoint error target of 0.25 CSS pixels. Chords are clipped to the viewport, and unresolved spans at the subdivision limit are omitted. This is an approximation near the viewport boundary, especially for nearly tangent arcs. Exactly antipodal endpoints require an intermediate direction to specify a great-circle arc.

Canvas uses CSS pixels for the view and a separate backing size with a device pixel ratio capped at 2.5. Rendering runs on demand. The sky/ground fill is sampled into a smaller buffer with a longest side of at most 380 pixels. Curves, points and labels use the full backing resolution.
