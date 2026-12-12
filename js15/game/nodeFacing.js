// Which way each space faces in the real Board Game Island (degrees, atan2(x, z), the game's own yaw convention): the
// way the roller turns to at the start of their turn (towards the board camera), measured in the traces of the real
// game (spaces the traces never had a roller on are in between their neighbours). The game keeps it per path node
// (node + 0x54). Space-mates stand round it at 100 game units (realWalk.js spotOffset) and face the other way.
export const ISLAND_FACE = [0, 0, 0, 2, -8, -4, -7, 4, 16, 27, 16, 4, -6, -17, -28, -40, -48, -29, -38, -46, -52, -64, -74, -85, -84, -84, -85, -87, -96, -104, -112, -121, -137, -153, -150, -147, -141, -136, -153, 176, 148, 119, 130, 142, 136, 126, 104, 81, 82, 84, 85, 72, 60, 49, 39, 28, 20, 12, 1, -10, -21, 117, 156, -164, -125, -86, -94, -101, -109, -122, -134, -146, -159, -172, 176, 176, 176, 176, 176, 176];
export const VOLCANO_FACE = [-40, -11, 19, 48, 78, 107, 91, 76, 60, 60];
