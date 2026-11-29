/**
 * Improved "Noising" Method
 *
 * Fixes & Improvements over original Python noiser.py:
 * 1. Operation Order Fix:
 *    - Censor:   1) Add per-channel pseudo-random noise (mod 256) -> 2) Rotate channels (R'=G, G'=B, B'=R)
 *    - Uncensor: 1) Un-rotate channels (R=B', G=R', B=G')         -> 2) Subtract per-channel noise (mod 256)
 *    In the original code, uncensor subtracted noise BEFORE un-rotating channels, which only worked
 *    accidentally because the noise value was identical across R, G, and B.
 * 2. Non-Linear Per-Channel Hash:
 *    - The original formula `(col + 63) * (row + 1) * 71` produced a visible grid/moire pattern and
 *      added the exact same offset to R, G, and B.
 *    - We now use a fast non-linear 32-bit coordinate+channel hash so every pixel and every RGB channel
 *      gets an independent uniform byte offset (0..255), eliminating grid patterns completely.
 */

/**
 * Deterministic non-linear byte hash for (x, y, channel)
 * @param {number} x - Unscaled X offset within region (0 .. sizeX - 1)
 * @param {number} y - Unscaled Y offset within region (0 .. sizeY - 1)
 * @param {number} channel - Color channel (0 = R, 1 = G, 2 = B)
 * @returns {number} 0..255
 */
export function noiseOffset(x, y, channel) {
    let h = (
        Math.imul(x + 63, 0x85ebca6b) ^
        Math.imul(y + 17, 0xc2b2ae35) ^
        Math.imul(channel + 1, 0x27d4eb2f)
    ) >>> 0;
    h ^= h >>> 16;
    h = Math.imul(h, 0x7feb352d) >>> 0;
    h ^= h >>> 15;
    h = Math.imul(h, 0x846ca68b) >>> 0;
    h ^= h >>> 16;
    return h & 0xff;
}

/**
 * Censors a rectangular region in-place using non-linear RGB noise + channel rotation.
 */
export function censor(data, imgWidth, posX, posY, sizeX, sizeY) {
    if (sizeX <= 0 || sizeY <= 0) return data;

    for (let y = 0; y < sizeY; y++) {
        const rowOffset = (posY + y) * imgWidth;
        for (let x = 0; x < sizeX; x++) {
            const idx = (rowOffset + posX + x) * 4;

            // Step 1: Add independent pseudo-random noise to each RGB channel (mod 256)
            const rNoised = (data[idx] + noiseOffset(x, y, 0)) & 0xff;
            const gNoised = (data[idx + 1] + noiseOffset(x, y, 1)) & 0xff;
            const bNoised = (data[idx + 2] + noiseOffset(x, y, 2)) & 0xff;

            // Step 2: Hue shift by rotating channels (R <- G, G <- B, B <- R)
            data[idx] = gNoised;
            data[idx + 1] = bNoised;
            data[idx + 2] = rNoised;
        }
    }

    return data;
}

/**
 * Uncensors a rectangular region in-place by reversing channel rotation and subtracting RGB noise.
 * Supports integer upscaled images (scale >= 1).
 */
export function uncensor(data, imgWidth, posX, posY, sizeX, sizeY, scale = 1) {
    if (sizeX <= 0 || sizeY <= 0) return data;

    const scaledPosX = posX * scale;
    const scaledPosY = posY * scale;
    const scaledSizeX = sizeX * scale;
    const scaledSizeY = sizeY * scale;

    for (let y = 0; y < scaledSizeY; y++) {
        const baseY = (y / scale) | 0;
        const rowOffset = (scaledPosY + y) * imgWidth;

        for (let x = 0; x < scaledSizeX; x++) {
            const baseX = (x / scale) | 0;
            const idx = (rowOffset + scaledPosX + x) * 4;

            // Step 1: Reverse channel rotation first!
            // Since censor set: data[0]=gNoised, data[1]=bNoised, data[2]=rNoised
            const rNoised = data[idx + 2];
            const gNoised = data[idx];
            const bNoised = data[idx + 1];

            // Step 2: Subtract the exact per-channel noise (mod 256)
            data[idx] = (rNoised - noiseOffset(baseX, baseY, 0)) & 0xff;
            data[idx + 1] = (gNoised - noiseOffset(baseX, baseY, 1)) & 0xff;
            data[idx + 2] = (bNoised - noiseOffset(baseX, baseY, 2)) & 0xff;
        }
    }

    return data;
}
