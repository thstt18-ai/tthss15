import { Router, Request, Response, NextFunction } from 'express';
import { arbiGuard } from '../arbiGuard';

const router = Router();

// Middleware для защиты критических операций Arbi-Guard
const requireAuth = (req: Request, res: Response, next: NextFunction) => {
  // Ограничиваем доступ только для localhost в режиме разработки
  const isLocal = req.ip === '127.0.0.1' || req.ip === '::1' || req.ip?.startsWith('::ffff:127.0.0.1');
  const isDev = process.env.NODE_ENV === 'development';
  
  if (!isDev && !isLocal) {
    return res.status(403).json({
      success: false,
      error: 'Доступ запрещен. Arbi-Guard управление доступно только локально.'
    });
  }
  
  next();
};

router.get('/status', async (req, res) => {
  try {
    const hardLimits = arbiGuard.getHardLimits();
    const circuitBreakerState = arbiGuard.getCircuitBreakerState();

    res.json({
      success: true,
      hardLimits,
      circuitBreakerState,
      isRunning: (arbiGuard as any).isRunning
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.post('/start', requireAuth, async (req, res) => {
  try {
    await arbiGuard.start();
    res.json({
      success: true,
      message: 'Arbi-Guard запущен'
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.post('/stop', requireAuth, async (req, res) => {
  try {
    arbiGuard.stop();
    res.json({
      success: true,
      message: 'Arbi-Guard остановлен'
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.get('/limits', async (req, res) => {
  try {
    const limits = arbiGuard.getHardLimits();
    res.json({
      success: true,
      limits
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.get('/circuit-breaker', async (req, res) => {
  try {
    const state = arbiGuard.getCircuitBreakerState();
    res.json({
      success: true,
      state
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

export default router;
