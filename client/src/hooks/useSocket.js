import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';

const SOCKET_URL = import.meta.env.VITE_API_BASE_URL || undefined;

export function useSocket({ onPathwayUpdated, onLocationUpdated, onPhotoApproved, onReportSubmitted }) {
  const [connected, setConnected] = useState(false);
  const socketRef = useRef(null);

  const callbacksRef = useRef({
    onPathwayUpdated,
    onLocationUpdated,
    onPhotoApproved,
    onReportSubmitted
  });
  callbacksRef.current = {
    onPathwayUpdated,
    onLocationUpdated,
    onPhotoApproved,
    onReportSubmitted
  };

  useEffect(() => {
    const socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      withCredentials: true
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      socket.emit('campus:subscribe');
    });

    socket.on('disconnect', () => {
      setConnected(false);
    });

    socket.on('pathway:updated', (payload) => {
      callbacksRef.current.onPathwayUpdated?.(payload);
    });

    socket.on('location:updated', (payload) => {
      callbacksRef.current.onLocationUpdated?.(payload);
    });

    socket.on('photo:approved', (payload) => {
      callbacksRef.current.onPhotoApproved?.(payload);
    });

    socket.on('report:submitted', (payload) => {
      callbacksRef.current.onReportSubmitted?.(payload);
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  return { socket: socketRef.current, connected };
}
