# Multiplayer pose + Mansion rear gallery hotfix

## Multiplayer character pose
- Remote airborne state is now sent by the authoritative server as snapshot field 10.
- Server computes it from `GameMap.supported(x, y, z)`, not from vertical delta.
- `airUntil` remains unchanged for weapon spread only.
- Client animation no longer infers jumping from interpolated Y changes; climbing stairs will stay in walk/run.

## Mansion
- Rear upper opening widened to approximately 3.5m.
- Upper landing top is aligned with the last stair tread at y=8.4m.
- Added a rear exterior gallery deck, split outer railing, and side rails.
- The existing rear stair now overlaps the landing/deck, avoiding a small gap.
- Window openings remain free of glass collision; existing window frame geometry is retained.

## Compatibility
- Update both client and server together. Older servers do not send the authoritative airborne field; the client treats a missing field as grounded.
