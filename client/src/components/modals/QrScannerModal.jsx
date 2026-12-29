import { useEffect, useRef, useState } from 'react';
import { Camera, QrCode, Upload, X } from 'lucide-react';
import { parseCampusQrPayload } from '../../utils/qrSvg.js';

export default function QrScannerModal({
  isOpen,
  onClose,
  locations = [],
  onScannedStartLocation,
  onScannedDestination
}) {
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [manualInput, setManualInput] = useState('');
  const [scanMsg, setScanMsg] = useState('');
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);

  const stopCamera = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const tr of streamRef.current.getTracks()) tr.stop();
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setCameraError('');
      setScanMsg('');
    }
    return () => stopCamera();
  }, [isOpen]);

  if (!isOpen) return null;

  const handleDecodedValue = (rawValue) => {
    const parsed = parseCampusQrPayload(rawValue);
    if (!parsed) {
      setScanMsg('QR scanned, but no valid Presidency Maps campus location code was found.');
      return;
    }
    if (parsed.type === 'start') {
      const matched = locations.find(
        (l) => l.locationId === parsed.locationId || l.officialName.toLowerCase() === parsed.locationId.toLowerCase()
      );
      if (!matched) {
        setScanMsg(`Unknown campus starting point ID: "${parsed.locationId}".`);
        return;
      }
      stopCamera();
      onScannedStartLocation?.(matched);
      onClose();
      return;
    }
    if (parsed.type === 'location') {
      const matched = locations.find((l) => l.locationId === parsed.locationId);
      if (matched) {
        stopCamera();
        onScannedStartLocation?.(matched);
        onClose();
        return;
      }
    }
    if (parsed.type === 'building') {
      stopCamera();
      onScannedDestination?.(parsed);
      onClose();
    }
  };

  const startCameraScan = async () => {
    setCameraError('');
    setScanMsg('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access requires HTTPS or a supported browser. Upload a QR image or choose a campus QR sticker below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play?.().catch(() => {});
        }
      }, 50);

      if (typeof window.BarcodeDetector === 'function') {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        timerRef.current = setInterval(async () => {
          if (!videoRef.current || videoRef.current.readyState < 2) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes?.length > 0 && codes[0].rawValue) {
              handleDecodedValue(codes[0].rawValue);
            }
          } catch {
            // Ignore single-frame detection errors
          }
        }, 350);
      } else {
        setScanMsg('Camera live. Automatic QR frame decoding is unavailable in this browser — upload a QR image or enter code below.');
      }
    } catch (err) {
      setCameraError(err.message || 'Unable to open device camera.');
    }
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanMsg('');
    if (typeof window.BarcodeDetector !== 'function') {
      setScanMsg('This browser does not support native image QR decoding. Paste the QR link or tap a campus QR preset below.');
      return;
    }
    try {
      const bmp = await createImageBitmap(file);
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      const codes = await detector.detect(bmp);
      if (codes?.length > 0 && codes[0].rawValue) {
        handleDecodedValue(codes[0].rawValue);
      } else {
        setScanMsg('No QR code detected inside that image.');
      }
    } catch (err) {
      setScanMsg(`Could not decode image: ${err.message}`);
    }
  };

  const presetStickers = locations
    .filter((l) =>
      ['university_entrance', 'central_library', 'school_of_management', 'canteen', 'k_block', 'gate_2'].includes(
        l.locationId
      )
    )
    .slice(0, 6);

  return (
    <div className="pm-modal-backdrop" onClick={onClose}>
      <div className="pm-modal" onClick={(e) => e.stopPropagation()}>
        <div className="pm-modal-header">
          <div className="pm-modal-title">
            <QrCode size={18} color="#1a73e8" /> Scan Campus Location QR
          </div>
          <button type="button" className="pm-icon-ghost" onClick={onClose} aria-label="Close QR Scanner">
            <X size={18} />
          </button>
        </div>

        <div className="pm-modal-body pm-form-stack">
          <p className="pm-modal-intro">
            Scan any Presidency University QR sign (<code>?start=...</code>) to automatically set your{' '}
            <strong>Starting Point</strong> and pick where to walk next.
          </p>

          {cameraError && <div className="pm-warning-box">{cameraError}</div>}
          {scanMsg && <div className="pm-inline-notice">{scanMsg}</div>}

          <div className="pm-qr-camera-box">
            {cameraActive ? (
              <>
                <video ref={videoRef} playsInline muted className="pm-qr-video" />
                <button type="button" className="pm-btn-danger-sm" onClick={stopCamera}>
                  Stop Camera
                </button>
              </>
            ) : (
              <div className="pm-inline-row" style={{ justifyContent: 'center', width: '100%' }}>
                <button type="button" className="pm-btn-primary" onClick={startCameraScan}>
                  <Camera size={16} /> Open Camera Scanner
                </button>
                <label className="pm-btn-secondary" style={{ cursor: 'pointer' }}>
                  <Upload size={15} /> Scan QR Image
                  <input type="file" accept="image/*" hidden onChange={handleImageUpload} />
                </label>
              </div>
            )}
          </div>

          <form
            className="pm-step-custom-row"
            onSubmit={(e) => {
              e.preventDefault();
              handleDecodedValue(manualInput);
            }}
          >
            <input
              type="text"
              placeholder="Paste QR URL (?start=central_library) or location ID"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
            />
            <button type="submit" className="pm-btn-sm-primary" disabled={!manualInput.trim()}>
              Set Start
            </button>
          </form>

          {presetStickers.length > 0 && (
            <div className="pm-section" style={{ marginTop: 4 }}>
              <h4>Campus Wall QR Check-In Points</h4>
              <div className="pm-nearby-chips">
                {presetStickers.map((loc) => (
                  <button
                    key={`qr-pre-${loc.locationId}`}
                    type="button"
                    className="pm-nearby-chip"
                    onClick={() => {
                      stopCamera();
                      onScannedStartLocation?.(loc);
                      onClose();
                    }}
                  >
                    <strong>{loc.officialName}</strong>
                    <small>Set as QR Start</small>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
