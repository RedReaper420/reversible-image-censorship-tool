/**
 * Improved "Subtracting" Method
 *
 * Fixes & Improvements over original Python subtractor.py:
 * 1. Strictly In-Bounds Fix:
 *    The original code added `shift` (0 or 1) to `pos_x + col` and `pos_y + row`,
 *    which spilled 1 pixel outside the user-selected region on the right and bottom edges
 *    and threw an IndexError when a region touched the right or bottom edge of the image.
 *    We now check bounds so all reads and writes stay 100% strictly inside [0..sizeX-1, 0..sizeY-1].
 * 2. Flat-Color Silhouette Fix:
 *    In the original code, flat color areas (common in anime/pixel art) became pure black (0, 0, 0)
 *    because `current - neighbor == 0`, leaving high-contrast outlines clearly visible.
 *    We now include a deterministic checkerboard constant offset so flat areas also scramble
 *    into textured color patterns while remaining 100% reversible.
 */

function checkerBias(bx, by, ch) {
    // Deterministic odd constant bias per channel to break zero-difference black silhouettes
    return ((bx * 37 + by * 59 + (ch + 1) * 43) & 0xff);
}

/**
 * Censors a rectangular region in-place using bounded checkerboard differential subtraction.
 */
export function censor(data, imgWidth, posX, posY, sizeX, sizeY) {
    if (sizeX <= 0 || sizeY <= 0) return data;

    // Pass 1: Horizontal checkerboard subtraction along rows
    for (let row = 0; row < sizeY; row++) {
        const shift = row & 1;
        for (let col = 0; col < sizeX; col++) {
            const targetCol = col + shift;
            if (targetCol >= sizeX) continue; // Stay strictly inside the region!

            const curIdx = ((posY + row) * imgWidth + (posX + targetCol)) * 4;
            const prevIdx = col > 0
                ? ((posY + row) * imgWidth + (posX + targetCol - 1)) * 4
                : -1;

            for (let ch = 0; ch < 3; ch++) {
                const neighborVal = prevIdx >= 0 ? data[prevIdx + ch] : 0;
                const bias = checkerBias(targetCol, row, ch);
                data[curIdx + ch] = (data[curIdx + ch] - neighborVal - bias) & 0xff;
            }
        }
    }

    // Pass 2: Vertical checkerboard subtraction along columns
    for (let row = 0; row < sizeY; row++) {
        for (let col = 0; col < sizeX; col++) {
            const shift = (col + 1) & 1;
            const targetRow = row + shift;
            if (targetRow >= sizeY) continue; // Stay strictly inside the region!

            const curIdx = ((posY + targetRow) * imgWidth + (posX + col)) * 4;
            const prevIdx = row > 0
                ? ((posY + targetRow - 1) * imgWidth + (posX + col)) * 4
                : -1;

            for (let ch = 0; ch < 3; ch++) {
                const neighborVal = prevIdx >= 0 ? data[prevIdx + ch] : 0;
                const bias = checkerBias(col, targetRow, ch);
                data[curIdx + ch] = (data[curIdx + ch] - neighborVal - bias) & 0xff;
            }
        }
    }

    return data;
}

/**
 * Uncensors a rectangular region in-place by reversing vertical and horizontal checkerboard subtraction.
 * Supports integer upscaled images (scale >= 1).
 */
export function uncensor(data, imgWidth, posX, posY, sizeX, sizeY, scale = 1) {
    if (sizeX <= 0 || sizeY <= 0) return data;

    const scaledPosX = posX * scale;
    const scaledPosY = posY * scale;
    const scaledSizeX = sizeX * scale;
    const scaledSizeY = sizeY * scale;

    // Reverse Pass 2: Vertical checkerboard addition (bottom to top)
    for (let row = scaledSizeY - 1; row >= 0; row--) {
        const baseRow = (row / scale) | 0;
        for (let col = 0; col < scaledSizeX; col++) {
            const baseCol = (col / scale) | 0;
            const shift = (((baseCol + 1) & 1) * scale);
            const targetRow = row + shift;
            if (targetRow >= scaledSizeY) continue;

            const baseTargetRow = (targetRow / scale) | 0;
            const curIdx = ((scaledPosY + targetRow) * imgWidth + (scaledPosX + col)) * 4;
            const prevIdx = baseRow > 0
                ? ((scaledPosY + targetRow - scale) * imgWidth + (scaledPosX + col)) * 4
                : -1;

            for (let ch = 0; ch < 3; ch++) {
                const neighborVal = prevIdx >= 0 ? data[prevIdx + ch] : 0;
                const bias = checkerBias(baseCol, baseTargetRow, ch);
                data[curIdx + ch] = (data[curIdx + ch] + neighborVal + bias) & 0xff;
            }
        }
    }

    // Reverse Pass 1: Horizontal checkerboard addition (right to left)
    for (let row = 0; row < scaledSizeY; row++) {
        const baseRow = (row / scale) | 0;
        const shift = (baseRow & 1) * scale;
        for (let col = scaledSizeX - 1; col >= 0; col--) {
            const baseCol = (col / scale) | 0;
            const targetCol = col + shift;
            if (targetCol >= scaledSizeX) continue;

            const baseTargetCol = (targetCol / scale) | 0;
            const curIdx = ((scaledPosY + row) * imgWidth + (scaledPosX + targetCol)) * 4;
            const prevIdx = baseCol > 0
                ? ((scaledPosY + row) * imgWidth + (scaledPosX + targetCol - scale)) * 4
                : -1;

            for (let ch = 0; ch < 3; ch++) {
                const neighborVal = prevIdx >= 0 ? data[prevIdx + ch] : 0;
                const bias = checkerBias(baseTargetCol, baseRow, ch);
                data[curIdx + ch] = (data[curIdx + ch] + neighborVal + bias) & 0xff;
            }
        }
    }

    return data;
}
