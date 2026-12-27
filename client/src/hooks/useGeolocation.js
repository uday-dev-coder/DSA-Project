import { useCallback, useEffect, useRef, useState } from 'react';

export function useGeolocation() {
  const [status, setStatus] = useState('idle'); // idle | requesting | active | denied | unavailable | timeout | error
  const [errorMessage, setErrorMessage] = useState('');
  const [position, setPosition] = useState(null); // { latitude, longitude, accuracy, heading, speed, timestamp }
  const watchIdRef = useRef(null);

  const stopTracking = useCallback(() => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setStatus((prev) => (prev === 'active' || prev === 'requesting' ? 'idle' : prev));
  }, []);

  const handlePositionSuccess = useCallback((pos) => {
    const { latitude, longitude, accuracy, heading, speed } = pos.coords;
    setPosition({
      latitude,
      longitude,
      accuracy: Math.round(accuracy || 0),
      heading: typeof heading === 'number' && !Number.isNaN(heading) ? heading : null,
      speed: typeof speed === 'number' && !Number.isNaN(speed) ? speed : null,
      timestamp: pos.timestamp || Date.now()
    });
    setStatus('active');
    setErrorMessage('');
  }, []);

  const handlePositionError = useCallback((err) => {
    switch (err.code) {
      case err.PERMISSION_DENIED:
        setStatus('denied');
        setErrorMessage(
          'Location permission was denied. Allow GPS access in browser settings or choose a manual starting point (e.g., University Main Entrance).'
        );
        break;
      case err.POSITION_UNAVAILABLE:
        setStatus('unavailable');
        setErrorMessage(
          'GPS signal is currently unavailable on your device. Indoor GPS can be inaccurate—please select a manual starting point.'
        );
        break;
      case err.TIMEOUT:
        setStatus('timeout');
        setErrorMessage(
          'GPS request timed out. Move near an open sky area or select a manual starting point.'
        );
        break;
      default:
        setStatus('error');
        setErrorMessage(err.message || 'Unable to read live GPS coordinates.');
    }
  }, []);

  const startTracking = useCallback(() => {
    if (!navigator.geolocation) {
      setStatus('unavailable');
      setErrorMessage('Browser Geolocation API is not supported on this device.');
      return;
    }
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }

    setStatus('requesting');
    setErrorMessage('');
    watchIdRef.current = navigator.geolocation.watchPosition(
      handlePositionSuccess,
      handlePositionError,
      {
        enableHighAccuracy: true,
        maximumAge: 2000,
        timeout: 12000
      }
    );
  }, [handlePositionError, handlePositionSuccess]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const clearError = useCallback(() => {
    setErrorMessage('');
    setStatus((prev) => (prev === 'active' || prev === 'requesting' ? prev : 'idle'));
  }, []);

  const poorAccuracy = Boolean(position && position.accuracy > 35);

  return {
    status,
    errorMessage,
    position,
    poorAccuracy,
    isTracking: status === 'active' || status === 'requesting',
    startTracking,
    stopTracking,
    clearError
  };
}
