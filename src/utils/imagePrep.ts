export interface PreparedPhoto {
  id: string;
  previewUrl: string;
  mimeType: string;
  dataBase64: string;
  name: string;
}

const MAX_DIMENSION = 1280;
const JPEG_QUALITY = 0.82;

function drawImageToJpegBase64(img: HTMLImageElement): { dataBase64: string; previewUrl: string } {
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;

  if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
    if (width >= height) {
      height = Math.round((height * MAX_DIMENSION) / width);
      width = MAX_DIMENSION;
    } else {
      width = Math.round((width * MAX_DIMENSION) / height);
      height = MAX_DIMENSION;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Impossibile elaborare l’immagine nel browser.');
  }
  ctx.drawImage(img, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  const commaIdx = dataUrl.indexOf(',');
  const dataBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return { dataBase64, previewUrl: dataUrl };
}

export function preparePhotoFromFile(file: File): Promise<PreparedPhoto> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const { dataBase64, previewUrl } = drawImageToJpegBase64(img);
        URL.revokeObjectURL(objectUrl);
        resolve({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          previewUrl,
          mimeType: 'image/jpeg',
          dataBase64,
          name: file.name || 'foto-cantiere.jpg',
        });
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Impossibile leggere il file immagine ${file.name}.`));
    };
    img.src = objectUrl;
  });
}

export function preparePhotoFromUrl(url: string, name: string): Promise<PreparedPhoto> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const { dataBase64, previewUrl } = drawImageToJpegBase64(img);
        resolve({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          previewUrl,
          mimeType: 'image/jpeg',
          dataBase64,
          name,
        });
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('Impossibile caricare l’immagine di esempio.'));
    img.src = url;
  });
}
