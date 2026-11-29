/**
 * Improved Metadata Steganography Module (js/data.js)
 *
 * Stores and extracts uncensoring metadata in an extra 1-pixel row appended to the bottom of the image.
 *
 * Data Row Layout (from right to left, x = width - 1 - offset):
 * - Offset 0 (1 px): R = flag_mixing, G = flag_noising, B = Scale Mark bit 0 (0)
 * - Offset 1 (1 px): R = Format v2 marker (1), G = flag_subtracting, B = Scale Mark bit 1 (1)
 * - Offset 2..65 (64 px per block of 3 regions, 16 bits per coordinate):
 *   R channel: Region (3*k + 0) [posX, posY, sizeX, sizeY]
 *   G channel: Region (3*k + 1) [posX, posY, sizeX, sizeY]
 *   B channel: Region (3*k + 2) [posX, posY, sizeX, sizeY]
 */

export const WORD = 16;
export const MIN_IMAGE_WIDTH = 2 + WORD * 4; // 66 pixels

export function getMaxRegions(width, scale = 1) {
    if (width < MIN_IMAGE_WIDTH * scale) return 0;
    return Math.floor((width - 2 * scale) / (WORD * 4 * scale)) * 3;
}

export function bitWrite(channelValue, dataBit) {
    const val = channelValue & 0xff;
    const bit = dataBit & 1;
    const sign = val === 255 ? -1 : 1;
    return val + (((val & 1) ^ bit) * sign);
}

export function bitRead(channelValue) {
    return channelValue & 1;
}

export function inject(data, width, height, regions, methods) {
    const maxRegions = getMaxRegions(width, 1);
    if (maxRegions === 0) {
        throw new Error(`Image must be at least ${MIN_IMAGE_WIDTH} pixels wide to store metadata.`);
    }

    const newHeight = height + 1;
    const newData = new Uint8Array(width * newHeight * 4);
    newData.set(data);

    const lastOrigRowStart = (height - 1) * width * 4;
    const metaRowStart = height * width * 4;
    newData.set(data.subarray(lastOrigRowStart, lastOrigRowStart + width * 4), metaRowStart);

    const setMetaBit = (offsetFromRight, channel, bit) => {
        const x = width - 1 - offsetFromRight;
        const idx = (metaRowStart + x * 4) + channel;
        newData[idx] = bitWrite(newData[idx], bit);
    };

    // Scale mark in B channel
    setMetaBit(0, 2, 0);
    setMetaBit(1, 2, 1);

    // Method flags & v2 marker
    setMetaBit(0, 0, methods.mixing ? 1 : 0);
    setMetaBit(0, 1, methods.noising ? 1 : 0);
    setMetaBit(1, 0, 1); // Format v2 signature bit
    setMetaBit(1, 1, methods.subtracting ? 1 : 0);

    for (let r = 0; r < maxRegions; r++) {
        const reg = r < regions.length ? regions[r] : { x: 0, y: 0, w: 0, h: 0 };
        const posX = Math.max(0, Math.min(65535, reg.x | 0));
        const posY = Math.max(0, Math.min(65535, reg.y | 0));
        const sizeX = Math.max(0, Math.min(65535, reg.w | 0));
        const sizeY = Math.max(0, Math.min(65535, reg.h | 0));

        const channel = r % 3;
        const rShift = Math.floor(r / 3) * 4;

        for (let i = 0; i < WORD; i++) {
            setMetaBit(2 + WORD * (0 + rShift) + i, channel, (posX >>> i) & 1);
            setMetaBit(2 + WORD * (1 + rShift) + i, channel, (posY >>> i) & 1);
            setMetaBit(2 + WORD * (2 + rShift) + i, channel, (sizeX >>> i) & 1);
            setMetaBit(2 + WORD * (3 + rShift) + i, channel, (sizeY >>> i) & 1);
        }
    }

    return { data: newData, width, height: newHeight };
}

export function inspect(data, width, height) {
    if (width < MIN_IMAGE_WIDTH || height < 2) {
        return { valid: false, reason: `Image must be at least ${MIN_IMAGE_WIDTH}x2 pixels.` };
    }

    const metaRowStart = (height - 1) * width * 4;
    const getMetaBit = (offsetFromRight, channel) => {
        const x = width - 1 - offsetFromRight;
        return bitRead(data[metaRowStart + x * 4 + channel]);
    };

    if (getMetaBit(0, 2) !== 0) {
        return { valid: false, reason: 'No scale marker found (rightmost B-channel bit is not 0).' };
    }

    const maxPossibleScale = Math.floor(width / MIN_IMAGE_WIDTH);
    let scale = 0;
    while (scale <= maxPossibleScale) {
        if (getMetaBit(scale, 2) === 1) {
            break;
        }
        scale++;
    }

    if (scale < 1 || scale > maxPossibleScale) {
        return { valid: false, reason: 'Valid scale marker not found within image width.' };
    }

    for (let s = 0; s < scale; s++) {
        if (getMetaBit(scale + s, 2) !== 1) {
            return { valid: false, reason: 'Inconsistent scale marker block.' };
        }
    }

    const unscaledHeight = height - scale;
    if (unscaledHeight < 1) {
        return { valid: false, reason: 'Invalid image height for detected scale.' };
    }

    const flagMixing = getMetaBit(0, 0) === 1;
    const flagNoising = getMetaBit(0, 1) === 1;
    const v2MarkerBit = getMetaBit(scale, 0) === 1;
    const flagSubtracting = getMetaBit(scale, 1) === 1;

    if (!v2MarkerBit) {
        return { valid: false, reason: 'Missing format v2 signature bit in metadata header.' };
    }

    if (!flagMixing && !flagNoising && !flagSubtracting) {
        return { valid: false, reason: 'No censorship methods are flagged in metadata.' };
    }

    const maxRegions = getMaxRegions(width, scale);
    const activeRegions = [];
    let seenEmptySlot = false;

    for (let r = 0; r < maxRegions; r++) {
        let posX = 0;
        let posY = 0;
        let sizeX = 0;
        let sizeY = 0;

        const channel = r % 3;
        const rShift = Math.floor(r / 3) * 4;

        for (let i = 0; i < WORD; i++) {
            const bitX = getMetaBit((2 + WORD * (0 + rShift) + i) * scale, channel);
            const bitY = getMetaBit((2 + WORD * (1 + rShift) + i) * scale, channel);
            const bitW = getMetaBit((2 + WORD * (2 + rShift) + i) * scale, channel);
            const bitH = getMetaBit((2 + WORD * (3 + rShift) + i) * scale, channel);

            posX += bitX * (1 << i);
            posY += bitY * (1 << i);
            sizeX += bitW * (1 << i);
            sizeY += bitH * (1 << i);
        }

        if (posX === 0 && posY === 0 && sizeX === 0 && sizeY === 0) {
            seenEmptySlot = true;
            continue;
        }

        // Unused slots after the last active region are always zeroed out by inject()
        if (seenEmptySlot) {
            return {
                valid: false,
                reason: 'Non-zero data found after empty region slot (not a valid metadata row).'
            };
        }

        if (
            sizeX <= 0 ||
            sizeY <= 0 ||
            posX < 0 ||
            posY < 0 ||
            (posX + sizeX) * scale > width ||
            (posY + sizeY) * scale > unscaledHeight
        ) {
            return {
                valid: false,
                reason: `Region #${r + 1} (${posX}, ${posY}, ${sizeX}x${sizeY}) exceeds image bounds.`
            };
        }

        activeRegions.push({ x: posX, y: posY, w: sizeX, h: sizeY });
    }

    if (activeRegions.length === 0) {
        return { valid: false, reason: 'No valid censored regions found in metadata row.' };
    }

    return {
        valid: true,
        isV2: v2MarkerBit,
        scale,
        methods: {
            mixing: flagMixing,
            subtracting: flagSubtracting,
            noising: flagNoising
        },
        regions: activeRegions
    };
}

export function extract(data, width, height) {
    const info = inspect(data, width, height);
    if (!info.valid) {
        throw new Error(`Cannot uncensor image: ${info.reason}`);
    }

    const newHeight = height - info.scale;
    const croppedData = data.slice(0, width * newHeight * 4);

    return {
        data: croppedData,
        width,
        height: newHeight,
        scale: info.scale,
        methods: info.methods,
        regions: info.regions
    };
}
