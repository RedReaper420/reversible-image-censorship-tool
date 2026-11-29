/**
 * Core Reversible Image Censorship Pipeline (js/core.js)
 */

import * as mixer from './methods/mixer.js';
import * as subtractor from './methods/subtractor.js';
import * as noiser from './methods/noiser.js';
import * as metadata from './data.js';

export { getMaxRegions, MIN_IMAGE_WIDTH, inspect } from './data.js';

export function validateRegions(regions, width, height) {
    if (!Array.isArray(regions) || regions.length === 0) {
        throw new Error('Please specify at least one region to censor.');
    }

    const maxRegions = metadata.getMaxRegions(width, 1);
    if (maxRegions === 0) {
        throw new Error(`Image must be at least ${metadata.MIN_IMAGE_WIDTH} pixels wide to be censored.`);
    }

    if (regions.length > maxRegions) {
        throw new Error(`Too many regions (${regions.length}). This image width (${width}px) supports up to ${maxRegions} regions.`);
    }

    const cleaned = [];
    for (let i = 0; i < regions.length; i++) {
        const r = regions[i];
        const x = Math.round(Number(r.x));
        const y = Math.round(Number(r.y));
        const w = Math.round(Number(r.w));
        const h = Math.round(Number(r.h));

        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)) {
            throw new Error(`Region #${i + 1} has non-numeric coordinates.`);
        }
        if (w <= 0 || h <= 0) {
            throw new Error(`Region #${i + 1} must have positive width and height (got ${w}x${h}).`);
        }
        if (x < 0 || y < 0 || x + w > width || y + h > height) {
            throw new Error(`Region #${i + 1} (${x}, ${y}, ${w}x${h}) is outside the image bounds (${width}x${height}).`);
        }
        cleaned.push({ x, y, w, h });
    }

    return cleaned;
}

export function applyMethodsOnly(rgbaData, width, height, regions, methods) {
    const out = new Uint8Array(rgbaData);

    if (methods.mixing) {
        for (let i = 0; i < regions.length; i++) {
            const r = regions[i];
            mixer.censor(out, width, r.x, r.y, r.w, r.h);
        }
    }
    if (methods.subtracting) {
        for (let i = 0; i < regions.length; i++) {
            const r = regions[i];
            subtractor.censor(out, width, r.x, r.y, r.w, r.h);
        }
    }
    if (methods.noising) {
        for (let i = 0; i < regions.length; i++) {
            const r = regions[i];
            noiser.censor(out, width, r.x, r.y, r.w, r.h);
        }
    }

    return out;
}

export function censorImage(rgbaData, width, height, regions, methods) {
    if (!methods.mixing && !methods.subtracting && !methods.noising) {
        throw new Error('Please select at least one censorship method (Mixing, Subtracting, or Noising).');
    }

    const validRegions = validateRegions(regions, width, height);
    const transformed = applyMethodsOnly(rgbaData, width, height, validRegions, methods);
    const injected = metadata.inject(transformed, width, height, validRegions, methods);

    return {
        data: injected.data,
        width: injected.width,
        height: injected.height,
        regions: validRegions,
        methods: { ...methods }
    };
}

export function uncensorImage(rgbaData, width, height) {
    const extracted = metadata.extract(rgbaData, width, height);
    const { data, scale, methods, regions } = extracted;

    if (methods.noising) {
        for (let i = regions.length - 1; i >= 0; i--) {
            const r = regions[i];
            noiser.uncensor(data, width, r.x, r.y, r.w, r.h, scale);
        }
    }
    if (methods.subtracting) {
        for (let i = regions.length - 1; i >= 0; i--) {
            const r = regions[i];
            subtractor.uncensor(data, width, r.x, r.y, r.w, r.h, scale);
        }
    }
    if (methods.mixing) {
        for (let i = regions.length - 1; i >= 0; i--) {
            const r = regions[i];
            mixer.uncensor(data, width, r.x, r.y, r.w, r.h, scale);
        }
    }

    return {
        data,
        width: extracted.width,
        height: extracted.height,
        scale,
        regions,
        methods
    };
}

export function upscaleImage(rgbaData, width, height, scale) {
    const s = Math.floor(Number(scale));
    if (s <= 1) {
        return { data: new Uint8Array(rgbaData), width, height };
    }

    const newWidth = width * s;
    const newHeight = height * s;
    const out = new Uint8Array(newWidth * newHeight * 4);

    for (let y = 0; y < newHeight; y++) {
        const srcY = (y / s) | 0;
        for (let x = 0; x < newWidth; x++) {
            const srcX = (x / s) | 0;
            const srcIdx = (srcY * width + srcX) * 4;
            const dstIdx = (y * newWidth + x) * 4;

            out[dstIdx] = rgbaData[srcIdx];
            out[dstIdx + 1] = rgbaData[srcIdx + 1];
            out[dstIdx + 2] = rgbaData[srcIdx + 2];
            out[dstIdx + 3] = rgbaData[srcIdx + 3];
        }
    }

    return { data: out, width: newWidth, height: newHeight };
}
