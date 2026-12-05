# Mansion classic-layout pass (HACHIHI)

## Reference target
This pass aligns the broad site plan with the classic `cs_mansion` reference: the two-storey house sits on the left/west side of the compound, the open lawn and tiled octagonal pool occupy the central/right yard, angular clipped hedges shape the approach, and a rectangular perimeter encloses the property. The CT approach remains open across the lawn.

Reference material used:
- CS Nation `cs_mansion` overview and description: https://csnation.net/maps/cs-mansion
- CS Wiki Mansion gallery (overview, outside, side/back yard, foyer, balcony): https://counterstrike.fandom.com/wiki/Mansion/Gallery
- Historical map description: https://counterstrike.fandom.com/wiki/Mansion

## Changes in this pass
- Rotated the complete Mansion coordinate system so the house reads on the left and the pool/courtyard reads to its right, matching the classic overview composition.
- Converted the perimeter from a square footprint to a landscape rectangle (132 x 109 world units).
- Transformed collision boxes, decorative geometry, spawn points/yaw, doors, room bounds, room-light bounds and switches together. Client and server map JSON files are kept byte-for-byte equivalent after serialization.
- Retained HACHIHI additions requested earlier: open room windows, upper gallery and rear upper-window access to the exterior landing/stairs. These are gameplay additions, not claims about the original beta map.

## Scope and limitation
This is a layout reconstruction guided by reference screenshots and the classic map description, not an exact BSP conversion. The original overview shows the broad site composition; the gallery supports the outside, side/back-yard, foyer and balcony spaces. Exact original BSP dimensions, textures and collision are not available in this project.
