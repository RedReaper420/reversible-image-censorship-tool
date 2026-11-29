/**
 * Improved "Mixing" Method
 *
 * Fixes & Improvements over original Python mixer.py:
 * 1. Square Region Fix: The original 6x transpose failed completely on square regions (size_x === size_y)
 *    because transpose^6 == identity, and had short cycle periods on many dimensions.
 *    We now use a deterministic bijective Fisher-Yates permutation seeded by the region's
 *    unscaled dimensions (baseW, baseH) via SplitMix32 PRNG.
 * 2. Upscale Fix (scale > 1): The original uncensor lost sub-block pixel offsets (col % scale, row % scale).
 *    We now permute entire (scale x scale) pixel blocks cleanly, preserving intra-block pixels.
 * 3. Speed: Single-pass O(W * H) permutation instead of 6 nested passes.
 */

/**
 * Fast deterministic 32-bit PRNG (SplitMix32)
 */
function createPRNG(seed) {
    let state = seed >>> 0;
    return function nextUInt32() {
        state = (state + 0x9e3779b9) >>> 0;
        let z = state;
        z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
        z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
        return (z ^ (z >>> 16)) >>> 0;
    };
}

/**
 * Generates a deterministic permutation table of length N = baseW * baseH.
 * perm[destIndex] = srcIndex
 */
function buildPermutation(baseW, baseH) {
    const count = baseW * baseH;
    const perm = new Int32Array(count);
    for (let i = 0; i < count; i++) {
        perm[i] = i;
    }

    // Seed depends deterministically on baseW and baseH
    const seed = (Math.imul(baseW, 0x1f123bb5) ^ Math.imul(baseH, 0x05491333) ^ 0x7f4a7c15) >>> 0;
    const rand = createPRNG(seed);

    // Fisher-Yates shuffle
    for (let i = count - 1; i > 0; i--) {
        const j = rand() % (i + 1);
        const tmp = perm[i];
        perm[i] = perm[j];
        perm[j] = tmp;
    }

    return perm;
}

/**
 * Censors a rectangular region in-place by permuting its pixels.
 * @param {Uint8Array} data - RGBA8888 flat array
 * @param {number} imgWidth - Total image width
 * @param {number} posX - Region X (left)
 * @param {number} posY - Region Y (top)
 * @param {number} sizeX - Region width
 * @param {number} sizeY - Region height
 */
export function censor(data, imgWidth, posX, posY, sizeX, sizeY) {
    if (sizeX <= 0 || sizeY <= 0) return data;

    const perm = buildPermutation(sizeX, sizeY);

    // Snapshot original region RGBA bytes
    const snapshot = new Uint8Array(sizeX * sizeY * 4);
    for (let y = 0; y < sizeY; y++) {
        const srcRowStart = ((posY + y) * imgWidth + posX) * 4;
        const dstRowStart = y * sizeX * 4;
        snapshot.set(data.subarray(srcRowStart, srcRowStart + sizeX * 4), dstRowStart);
    }

    // Write permuted pixels: destination cell d receives pixel from source cell perm[d]
    for (let dy = 0; dy < sizeY; dy++) {
        for (let dx = 0; dx < sizeX; dx++) {
            const destIdx = dy * sizeX + dx;
            const srcIdx = perm[destIdx];

            const snapOffset = srcIdx * 4;
            const imgOffset = ((posY + dy) * imgWidth + (posX + dx)) * 4;

            data[imgOffset] = snapshot[snapOffset];
            data[imgOffset + 1] = snapshot[snapOffset + 1];
            data[imgOffset + 2] = snapshot[snapOffset + 2];
            data[imgOffset + 3] = snapshot[snapOffset + 3];
        }
    }

    return data;
}

/**
 * Uncensors a rectangular region in-place by applying the exact inverse permutation.
 * Supports integer upscaled images (scale >= 1).
 */
export function uncensor(data, imgWidth, posX, posY, sizeX, sizeY, scale = 1) {
    if (sizeX <= 0 || sizeY <= 0) return data;

    const perm = buildPermutation(sizeX, sizeY);

    const scaledPosX = posX * scale;
    const scaledPosY = posY * scale;
    const scaledSizeX = sizeX * scale;
    const scaledSizeY = sizeY * scale;

    // Snapshot the scaled region
    const snapshot = new Uint8Array(scaledSizeX * scaledSizeY * 4);
    for (let y = 0; y < scaledSizeY; y++) {
        const srcRowStart = ((scaledPosY + y) * imgWidth + scaledPosX) * 4;
        const dstRowStart = y * scaledSizeX * 4;
        snapshot.set(data.subarray(srcRowStart, srcRowStart + scaledSizeX * 4), dstRowStart);
    }

    // Inverse mapping: during censor, destIdx received srcIdx = perm[destIdx].
    // So during uncensor, original cell srcIdx = perm[destIdx] is restored from destIdx!
    for (let by = 0; by < sizeY; by++) {
        for (let bx = 0; bx < sizeX; bx++) {
            const destIdx = by * sizeX + bx;
            const origIdx = perm[destIdx];
            const origBX = origIdx % sizeX;
            const origBY = (origIdx / sizeX) | 0;

            // Copy the entire (scale x scale) block preserving sub-pixel offsets (subX, subY)
            for (let subY = 0; subY < scale; subY++) {
                const snapRow = (by * scale + subY) * scaledSizeX;
                const imgRow = (scaledPosY + origBY * scale + subY) * imgWidth;
                for (let subX = 0; subX < scale; subX++) {
                    const snapOffset = (snapRow + (bx * scale + subX)) * 4;
                    const imgOffset = (imgRow + (scaledPosX + origBX * scale + subX)) * 4;

                    data[imgOffset] = snapshot[snapOffset];
                    data[imgOffset + 1] = snapshot[snapOffset + 1];
                    data[imgOffset + 2] = snapshot[snapOffset + 2];
                    data[imgOffset + 3] = snapshot[snapOffset + 3];
                }
            }
        }
    }

    return data;
}
