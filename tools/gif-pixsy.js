'use strict';

// Adapt the two-color quantizer and crop control from pixsy-1024x600.html.
window.createGifPixsy = function createGifPixsy(onChange) {
  const byId = id => document.getElementById(id);
  const field = byId('conversion');
  const enabled = byId('pixsy-enabled');
  const brightness = byId('brightness');
  const dither = byId('dither');
  const pixelSize = byId('pixel-size');
  const fit = byId('fit');
  const widthInput = byId('output-width');
  const heightInput = byId('output-height');
  const sourceSize = byId('source-size');
  const cropControl = byId('crop-control');
  const cropPreview = byId('crop-preview');
  const cropContext = cropPreview.getContext('2d');
  const cropZoom = byId('crop-zoom');
  const sample = document.createElement('canvas');
  const sampling = sample.getContext('2d', { alpha: false, willReadFrequently: true });
  const cropHandleRadius = 11;
  const maxZoom = 8;
  let image = null;
  let sourceSizeValue;
  let positionX = 0.5;
  let positionY = 0.5;
  let zoom = 1;
  let cropDrag = null;

  const bayerRanks = {
    2: [0, 2, 3, 1],
    4: [
       0,  8,  2, 10,
      12,  4, 14,  6,
       3, 11,  1,  9,
      15,  7, 13,  5,
    ],
    8: [
       0, 32,  8, 40,  2, 34, 10, 42,
      48, 16, 56, 24, 50, 18, 58, 26,
      12, 44,  4, 36, 14, 46,  6, 38,
      60, 28, 52, 20, 62, 30, 54, 22,
       3, 35, 11, 43,  1, 33,  9, 41,
      51, 19, 59, 27, 49, 17, 57, 25,
      15, 47,  7, 39, 13, 45,  5, 37,
      63, 31, 55, 23, 61, 29, 53, 21,
    ],
  };

  function readColor(value) {
    return [1, 3, 5].map(index => Number.parseInt(value.slice(index, index + 2), 16));
  }

  function quantize(source, sourceWidth, sourceHeight, settings) {
    const { step, cover, bias, diffuse, matrixSize, thresholds } = settings;
    sample.width = Math.ceil(settings.width / step);
    sample.height = Math.ceil(settings.height / step);
    const { width, height } = sample;
    const fitScale = (cover ? Math.max : Math.min)(settings.width / sourceWidth, settings.height / sourceHeight);
    const ratio = fitScale * (cover ? settings.zoom : 1);
    const drawnWidth = sourceWidth * ratio;
    const drawnHeight = sourceHeight * ratio;
    const x = (settings.width - drawnWidth) * (cover ? settings.x : 0.5);
    const y = (settings.height - drawnHeight) * (cover ? settings.y : 0.5);

    sampling.fillStyle = '#fff';
    sampling.fillRect(0, 0, width, height);
    sampling.imageSmoothingQuality = 'high';
    sampling.setTransform(width / settings.width, 0, 0, height / settings.height, 0, 0);
    sampling.drawImage(source, x, y, drawnWidth, drawnHeight);
    const data = sampling.getImageData(0, 0, width, height).data;
    const indices = new Uint8Array(width * height);
    let currentErrors = new Float32Array(width + 2);
    let nextErrors = new Float32Array(width + 2);

    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const pixel = row * width + col;
        const offset = pixel * 4;
        const luminance = 0.2126 * data[offset] + 0.7152 * data[offset + 1] + 0.0722 * data[offset + 2];
        const value = Math.max(0, Math.min(255, luminance + bias + currentErrors[col + 1]));
        const threshold = thresholds ? thresholds[(row % matrixSize) * matrixSize + col % matrixSize] : 128;
        const isLight = value >= threshold;
        indices[pixel] = Number(isLight);

        if (diffuse) {
          const error = (value - (isLight ? 255 : 0)) / 16;
          currentErrors[col + 2] += error * 7;
          nextErrors[col] += error * 3;
          nextErrors[col + 1] += error * 5;
          nextErrors[col + 2] += error;
        }
      }
      [currentErrors, nextErrors] = [nextErrors, currentErrors];
      nextErrors.fill(0);
    }
    return indices;
  }

  function expandIndices(indices, { width, height, step }, expanded) {
    if (step === 1) return indices;
    const columns = Math.ceil(width / step);
    for (let y = 0; y < height; y += step) {
      const sourceRow = (y / step) * columns;
      const targetRow = y * width;
      for (let x = 0; x < columns; x++) {
        const start = targetRow + x * step;
        expanded.fill(indices[sourceRow + x], start, Math.min(start + step, targetRow + width));
      }
      for (let row = 1; row < Math.min(step, height - y); row++) {
        expanded.copyWithin(targetRow + row * width, targetRow, targetRow + width);
      }
    }
    return expanded;
  }

  function cropLayout() {
    const { width: sourceWidth, height: sourceHeight } = sourceSizeValue;
    const scale = Math.min(cropPreview.width / sourceWidth, cropPreview.height / sourceHeight);
    const width = sourceWidth * scale;
    const height = sourceHeight * scale;
    const left = (cropPreview.width - width) / 2;
    const top = (cropPreview.height - height) / 2;
    const settings = readSettings();
    const aspect = (settings.width ?? sourceWidth) / (settings.height ?? sourceHeight);
    const cropWidth = Math.min(width, height * aspect) / zoom;
    const cropHeight = Math.min(height, width / aspect) / zoom;
    const travelX = width - cropWidth;
    const travelY = height - cropHeight;
    return {
      left, top, width, height, cropWidth, cropHeight, travelX, travelY,
      cropX: left + travelX * positionX,
      cropY: top + travelY * positionY,
    };
  }

  function renderCrop() {
    cropControl.hidden = !image || fit.value !== 'cover';
    if (cropControl.hidden) return;

    const { left, top, width, height, cropX, cropY, cropWidth, cropHeight } = cropLayout();
    cropPreview.tabIndex = 0;
    cropZoom.value = `${Math.round(zoom * 100)}%`;
    cropContext.clearRect(0, 0, cropPreview.width, cropPreview.height);
    cropContext.fillStyle = '#fff';
    cropContext.fillRect(left, top, width, height);
    cropContext.drawImage(image, left, top, width, height);
    cropContext.fillStyle = 'rgba(15, 12, 23, 0.6)';
    cropContext.beginPath();
    cropContext.rect(left, top, width, height);
    cropContext.rect(cropX, cropY, cropWidth, cropHeight);
    cropContext.fill('evenodd');
    cropContext.strokeStyle = '#211d30';
    cropContext.lineWidth = 5;
    cropContext.strokeRect(cropX, cropY, cropWidth, cropHeight);
    cropContext.strokeStyle = '#fff';
    cropContext.lineWidth = 2;
    cropContext.strokeRect(cropX, cropY, cropWidth, cropHeight);
    for (const x of [cropX, cropX + cropWidth]) {
      for (const y of [cropY, cropY + cropHeight]) {
        cropContext.fillStyle = '#211d30';
        cropContext.fillRect(x - 8, y - 8, 16, 16);
        cropContext.fillStyle = '#fff';
        cropContext.fillRect(x - 6, y - 6, 12, 12);
      }
    }
  }

  function cropPoint(event) {
    const bounds = cropPreview.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * cropPreview.width / bounds.width,
      y: (event.clientY - bounds.top) * cropPreview.height / bounds.height,
    };
  }

  function moveCrop(x, y) {
    positionX = Math.max(0, Math.min(1, x));
    positionY = Math.max(0, Math.min(1, y));
    refresh();
  }

  function resizeCrop(point, drag) {
    const deltaX = point.x - drag.start.x;
    const deltaY = point.y - drag.start.y;
    const lengthSquared = drag.vectorX ** 2 + drag.vectorY ** 2;
    const factor = 1 + (deltaX * drag.vectorX + deltaY * drag.vectorY) / lengthSquared;
    zoom = Math.max(1, Math.min(maxZoom, drag.zoom / Math.max(1 / maxZoom, factor)));
    const { left, top, travelX, travelY, cropWidth, cropHeight } = cropLayout();
    const nextX = drag.anchorX - (drag.vectorX < 0 ? cropWidth : 0);
    const nextY = drag.anchorY - (drag.vectorY < 0 ? cropHeight : 0);
    moveCrop(
      travelX > 0.01 ? (nextX - left) / travelX : positionX,
      travelY > 0.01 ? (nextY - top) / travelY : positionY,
    );
  }

  function dragCrop(point, layout) {
    const { left, top, travelX, travelY } = layout;
    moveCrop(
      travelX > 0.01 ? (point.x - left - cropDrag.offsetX) / travelX : positionX,
      travelY > 0.01 ? (point.y - top - cropDrag.offsetY) / travelY : positionY,
    );
  }

  cropPreview.addEventListener('pointerdown', event => {
    if (field.disabled || cropControl.hidden || cropPreview.tabIndex < 0 || cropDrag || event.button !== 0) return;
    const point = cropPoint(event);
    const layout = cropLayout();
    const { left, top, width, height, cropX, cropY, cropWidth, cropHeight } = layout;
    const right = cropX + cropWidth;
    const bottom = cropY + cropHeight;
    const nearLeft = Math.abs(point.x - cropX) <= Math.abs(point.x - right);
    const nearTop = Math.abs(point.y - cropY) <= Math.abs(point.y - bottom);
    const atHandle = Math.abs(point.x - (nearLeft ? cropX : right)) <= cropHandleRadius &&
      Math.abs(point.y - (nearTop ? cropY : bottom)) <= cropHandleRadius;
    if (atHandle) {
      cropDrag = {
        id: event.pointerId, start: point, zoom,
        anchorX: nearLeft ? right : cropX,
        anchorY: nearTop ? bottom : cropY,
        vectorX: nearLeft ? -cropWidth : cropWidth,
        vectorY: nearTop ? -cropHeight : cropHeight,
      };
    } else {
      if (point.x < left || point.x > left + width || point.y < top || point.y > top + height) return;
      const inside = point.x >= cropX && point.x <= right && point.y >= cropY && point.y <= bottom;
      cropDrag = {
        id: event.pointerId,
        offsetX: inside ? point.x - cropX : cropWidth / 2,
        offsetY: inside ? point.y - cropY : cropHeight / 2,
      };
      dragCrop(point, layout);
    }
    cropPreview.setPointerCapture(event.pointerId);
    cropPreview.classList.add('dragging');
  });

  cropPreview.addEventListener('pointermove', event => {
    if (field.disabled || cropControl.hidden || cropDrag?.id !== event.pointerId) return;
    const point = cropPoint(event);
    if (cropDrag.start) resizeCrop(point, cropDrag);
    else dragCrop(point, cropLayout());
  });

  cropPreview.addEventListener('lostpointercapture', event => {
    if (cropDrag?.id !== event.pointerId) return;
    cropDrag = null;
    cropPreview.classList.remove('dragging');
  });

  cropPreview.addEventListener('keydown', event => {
    if (field.disabled) return;
    if (!cropControl.hidden && ['+', '=', '-'].includes(event.key)) {
      event.preventDefault();
      const factor = event.key === '-' ? 1 / 1.1 : 1.1;
      zoom = Math.max(1, Math.min(maxZoom, zoom * factor));
      refresh();
      return;
    }
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!direction || cropControl.hidden) return;
    event.preventDefault();
    const step = event.shiftKey ? 0.1 : 0.02;
    moveCrop(positionX + direction[0] * step, positionY + direction[1] * step);
  });

  function resetCrop() {
    zoom = 1;
    moveCrop(0.5, 0.5);
  }


  function readSettings() {
    const matrixSize = Number(dither.value);
    return {
      enabled: enabled.checked,
      width: widthInput.valueAsNumber || null,
      height: heightInput.valueAsNumber || null,
      step: Number(pixelSize.value),
      zoom,
      cover: fit.value === 'cover',
      x: positionX,
      y: positionY,
      palette: [readColor(byId('dark').value), readColor(byId('light').value)],
      bias: Number(brightness.value),
      diffuse: dither.value === 'floyd-steinberg',
      matrixSize,
      thresholds: bayerRanks[matrixSize]?.map(rank => (rank + 0.5) * 255 / (matrixSize ** 2)),
    };
  }

  function refresh() {
    byId('pixsy-colors').hidden = !enabled.checked;
    byId('brightness-value').value = brightness.value;
    renderCrop();
    onChange();
  }

  function setSize(width, height) {
    widthInput.value = Math.min(width, 4096);
    heightInput.value = Math.min(height, 4096);
    refresh();
  }

  field.addEventListener('input', refresh);
  byId('default-size').addEventListener('click', () => setSize(1024, 600));
  sourceSize.addEventListener('click', () => setSize(sourceSizeValue.width, sourceSizeValue.height));
  byId('reset-crop').addEventListener('click', resetCrop);

  return {
    readSettings,
    setSource(source, width, height) {
      image = source;
      sourceSizeValue = source ? { width, height } : undefined;
      sourceSize.disabled = !source;
      renderCrop();
    },
    encode(source, sourceWidth, sourceHeight, settings, expanded) {
      return expandIndices(quantize(source, sourceWidth, sourceHeight, settings), settings, expanded);
    },
  };
};
