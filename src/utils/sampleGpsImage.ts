import sampleBackdropUrl from '../assets/images/gps_sample_backdrop_1797330084673.jpg';

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Generates a completely flattened, authentic high-resolution GPS Map Camera
 * reference PNG (1200 × 900) combining the daylight street photograph with a
 * realistic map thumbnail and translucent blue-grey GPS information panel.
 * No hidden metadata is kept — EditTxt AI processes it purely as a raster image.
 */
export async function generateGpsMapCameraSampleFile(): Promise<File> {
  const width = 1200;
  const height = 900;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // 1. Draw daylight street photograph backdrop
  await new Promise<void>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const scale = Math.max(width / img.width, height / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, (width - dw) / 2, (height - dh) / 2, dw, dh);
      resolve();
    };
    img.onerror = () => {
      // Fallback photographic sky/street gradient if image fails to load
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, '#5B8EC9');
      grad.addColorStop(0.55, '#9DBBE0');
      grad.addColorStop(0.62, '#6A716C');
      grad.addColorStop(1, '#3D4247');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
      resolve();
    };
    img.src = sampleBackdropUrl;
  });

  // 2. GPS Map Camera bottom overlay layout
  const padX = 28;
  const padBottom = 26;
  const panelH = 212;
  const panelY = height - padBottom - panelH;
  const mapW = 212;
  const gap = 14;
  const infoX = padX + mapW + gap;
  const infoW = width - infoX - padX;

  // --- Left Map Thumbnail Card ---
  ctx.save();
  roundRectPath(ctx, padX, panelY, mapW, panelH, 12);
  ctx.clip();

  // Map landmass
  ctx.fillStyle = '#E8ECEF';
  ctx.fillRect(padX, panelY, mapW, panelH);

  // Green parks on map
  ctx.fillStyle = '#C7E6C1';
  ctx.fillRect(padX + 18, panelY + 18, 62, 48);
  ctx.fillRect(padX + 132, panelY + 118, 68, 56);

  // Water body
  ctx.fillStyle = '#A8D2F5';
  ctx.beginPath();
  ctx.ellipse(padX + 46, panelY + 150, 34, 22, -0.3, 0, Math.PI * 2);
  ctx.fill();

  // Secondary streets
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(padX, panelY + 66);
  ctx.lineTo(padX + mapW, panelY + 84);
  ctx.moveTo(padX + 78, panelY);
  ctx.lineTo(padX + 94, panelY + panelH);
  ctx.moveTo(padX + 148, panelY);
  ctx.lineTo(padX + 132, panelY + panelH);
  ctx.stroke();

  // Primary highway arterial
  ctx.strokeStyle = '#FCD36A';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(padX, panelY + 132);
  ctx.quadraticCurveTo(padX + 102, panelY + 106, padX + mapW, panelY + 46);
  ctx.stroke();

  // Red location pin at center
  const pinX = padX + mapW * 0.52;
  const pinY = panelY + panelH * 0.48;
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(pinX, pinY + 2, 10, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#EA4335';
  ctx.beginPath();
  ctx.arc(pinX, pinY - 14, 12, Math.PI, 0);
  ctx.lineTo(pinX, pinY + 2);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#991B1B';
  ctx.beginPath();
  ctx.arc(pinX, pinY - 14, 4.5, 0, Math.PI * 2);
  ctx.fill();

  // Small Google Maps watermark bottom-left inside map
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(padX + 6, panelY + panelH - 22, 58, 16);
  ctx.fillStyle = '#374151';
  ctx.font = '600 11px "Noto Sans", sans-serif';
  ctx.fillText('Maps', padX + 13, panelY + panelH - 10);
  ctx.restore();

  // Crisp subtle border on map
  ctx.save();
  roundRectPath(ctx, padX, panelY, mapW, panelH, 12);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // --- Right Blue-Grey Translucent Information Panel ---
  ctx.save();
  roundRectPath(ctx, infoX, panelY, infoW, panelH, 14);
  const panelGrad = ctx.createLinearGradient(infoX, panelY, infoX + infoW, panelY + panelH);
  panelGrad.addColorStop(0, 'rgba(34, 48, 66, 0.86)');
  panelGrad.addColorStop(1, 'rgba(24, 36, 52, 0.89)');
  ctx.fillStyle = panelGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(186, 210, 235, 0.26)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // Top-right "GPS Map Camera" branding pill inside panel header
  const badgeW = 192;
  const badgeH = 30;
  const badgeX = infoX + infoW - badgeW - 16;
  const badgeY = panelY + 12;
  ctx.save();
  roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 6);
  ctx.fillStyle = 'rgba(15, 23, 36, 0.72)';
  ctx.fill();
  ctx.fillStyle = '#38BDF8';
  ctx.beginPath();
  ctx.arc(badgeX + 16, badgeY + 15, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '600 15px "Noto Sans", sans-serif';
  ctx.fillText('GPS Map Camera', badgeX + 30, badgeY + 20);
  ctx.restore();

  // Text content inside the blue-grey panel (crisp, realistic GPS Map Camera typography)
  const textX = infoX + 24;
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 3;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 1;

  // 1. Main Location Title
  ctx.font = '700 30px "Noto Sans", sans-serif';
  ctx.fillText('Nagpur, Maharashtra, India', textX, panelY + 48);

  // 2. Street Address
  ctx.fillStyle = '#F1F5F9';
  ctx.font = '400 20px "Noto Sans", sans-serif';
  ctx.fillText('43W8+3G9, Sitabuldi, Nagpur, Maharashtra 440012, India', textX, panelY + 88);

  // 3. GPS Coordinates
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '500 20px "Noto Sans", sans-serif';
  ctx.fillText('Lat 21.145800° Long 79.088155°', textX, panelY + 125);

  // 4. Date & Time
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '400 19px "Noto Sans", sans-serif';
  ctx.fillText('15/12/2026 02:19 PM GMT +05:30', textX, panelY + 160);

  // 5. Bottom Note
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '400 17px "Noto Sans", sans-serif';
  ctx.fillText('Note : Captured at Sitabuldi Main Road', textX, panelY + 194);
  ctx.restore();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to build sample PNG'))), 'image/png', 1);
  });

  return new File([blob], 'GPS_Map_Camera_Nagpur_Sample.png', { type: 'image/png' });
}
