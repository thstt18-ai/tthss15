import { Request, Response, NextFunction } from 'express';

export const requireAuth = (req: Request, res: Response, next: NextFunction) => {
  if (!req.session?.userId) {
    return res.status(401).json({ 
      success: false, 
      error: 'Не авторизован. Требуется вход в систему.' 
    });
  }
  next();
};

export const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
  if (!req.session?.userId) {
    return res.status(401).json({ 
      success: false, 
      error: 'Не авторизован' 
    });
  }

  if (req.session.role !== 'admin') {
    return res.status(403).json({ 
      success: false, 
      error: 'Доступ запрещён. Требуются права администратора.' 
    });
  }

  next();
};
