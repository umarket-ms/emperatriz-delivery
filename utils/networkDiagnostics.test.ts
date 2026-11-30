import {
  isNetworkError,
  logNetworkOnce,
  shortErrorMessage,
} from './networkDiagnostics';

describe('networkDiagnostics', () => {
  describe('isNetworkError', () => {
    it.each([
      'fetch failed: java.net.ConnectException: Failed to connect to /192.168.100.41:5501',
      'Network request failed',
      'connect ECONNREFUSED 127.0.0.1:5501',
      'Aborted',
      'Request timeout',
    ])('detecta fallo de red: %s', (message) => {
      expect(isNetworkError(new Error(message))).toBe(true);
      expect(isNetworkError(message)).toBe(true);
    });

    it.each([
      'Unexpected token',
      'HTTP 401 Unauthorized',
      'Refresh token not found',
      '',
    ])('no marca como red: %s', (message) => {
      expect(isNetworkError(new Error(message))).toBe(false);
    });

    it('tolera valores nulos', () => {
      expect(isNetworkError(null)).toBe(false);
      expect(isNetworkError(undefined)).toBe(false);
    });
  });

  it('acorta mensajes largos sin stack trace', () => {
    expect(shortErrorMessage(new Error('a'.repeat(500)), 20)).toBe(`${'a'.repeat(20)}…`);
  });

  describe('logNetworkOnce', () => {
    let warn: jest.SpyInstance;

    beforeEach(() => {
      warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
      warn.mockRestore();
    });

    it('avisa una sola vez por clave dentro de la ventana', () => {
      logNetworkOnce('test.token', 'primer aviso');
      logNetworkOnce('test.token', 'segundo aviso');
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith('primer aviso');
    });

    it('permite avisar de otro subsistema con la misma ventana', () => {
      logNetworkOnce('test.otro', 'otro aviso');
      expect(warn).toHaveBeenCalledWith('otro aviso');
    });

    it('vuelve a avisar pasado el intervalo', async () => {
      logNetworkOnce('test.ventana', 'antes', 20);
      await new Promise((resolve) => setTimeout(resolve, 30));
      logNetworkOnce('test.ventana', 'después', 20);
      expect(warn).toHaveBeenCalledTimes(2);
    });
  });
});
