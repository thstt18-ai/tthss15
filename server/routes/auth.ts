import { Router } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { storage } from '../storage';
import { users } from '@shared/schema';
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { Request, Response } from 'express'; // Import Request and Response types

const router = Router();

const loginSchema = z.object({
  username: z.string().min(1, 'Username обязателен'),
  password: z.string().min(1, 'Password обязателен'),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Текущий пароль обязателен'),
  newPassword: z.string().min(8, 'Новый пароль должен быть минимум 8 символов'),
});

router.post('/login', async (req, res) => {
  try {
    const { username, password } = loginSchema.parse(req.body);

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.username, username))
      .limit(1);

    if (!user || !user.passwordHash) {
      return res.status(401).json({
        success: false,
        error: 'Неверный логин или пароль'
      });
    }

    const isValidPassword = await bcrypt.compare(password, user.passwordHash);

    if (!isValidPassword) {
      return res.status(401).json({
        success: false,
        error: 'Неверный логин или пароль'
      });
    }

    if (!req.session) {
      return res.status(500).json({
        success: false,
        error: 'Session не инициализирована'
      });
    }

    req.session.userId = user.id;
    req.session.username = user.username;
    req.session.role = user.role || 'user';

    await new Promise<void>((resolve, reject) => {
      if (req.session) {
        req.session.save((err) => {
          if (err) reject(err);
          else resolve();
        });
      } else {
        reject(new Error('Session not initialized'));
      }
    });

    res.json({
      success: true,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error: any) {
    console.error('Login error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.post('/logout', (req, res) => {
  if (req.session) {
    req.session.destroy((err) => {
      if (err) {
        return res.status(500).json({
          success: false,
          error: 'Ошибка при выходе'
        });
      }
      res.clearCookie('connect.sid');
      res.json({ success: true });
    });
  } else {
    res.json({ success: true });
  }
});

router.get('/me', async (req, res) => {
  try {
    if (!req.session?.userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const [user] = await db.select().from(users).where(eq(users.id, req.session.userId)).limit(1);

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({
      id: user.id,
      username: user.username,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/change-password', async (req, res) => {
  try {
    if (!req.session?.userId) {
      return res.status(401).json({
        success: false,
        error: 'Не авторизован'
      });
    }

    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.id, req.session.userId))
      .limit(1);

    if (!user || !user.passwordHash) {
      return res.status(401).json({
        success: false,
        error: 'Пользователь не найден'
      });
    }

    const isValidPassword = await bcrypt.compare(currentPassword, user.passwordHash);

    if (!isValidPassword) {
      return res.status(401).json({
        success: false,
        error: 'Неверный старый пароль'
      });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);

    await db
      .update(users)
      .set({
        passwordHash,
        updatedAt: new Date(),
      })
      .where(eq(users.id, req.session.userId));

    res.json({ success: true });
  } catch (error: any) {
    console.error('Change password error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.post('/register', async (req: Request, res: Response) => {
  // 🚫 РЕГИСТРАЦИЯ ВРЕМЕННО ОТКЛЮЧЕНА
  // Только администратор может создавать новых пользователей через раздел "Пользователи"
  return res.status(403).json({
    success: false,
    error: 'Регистрация временно отключена',
    message: 'Для создания нового пользователя обратитесь к администратору',
    hint: 'Администратор может создать пользователя в разделе "Пользователи"'
  });
});

// Завершить все сессии (очистка) - только для админа
router.post('/clear-all-sessions', async (req: Request, res: Response) => {
  try {
    if (!req.session?.userId) {
      return res.status(401).json({
        success: false,
        error: 'Не авторизован'
      });
    }

    if (req.session.role !== 'admin') {
      return res.status(403).json({
        success: false,
        error: 'Требуются права администратора'
      });
    }

    // Уничтожить текущую сессию
    if (req.session) {
      req.session.destroy((err) => {
        if (err) {
          console.error('Error clearing sessions:', err);
        }
      });
    }

    res.clearCookie('connect.sid');
    res.json({ 
      success: true,
      message: 'Все сессии завершены. Все пользователи должны войти заново.'
    });
  } catch (error: any) {
    console.error('Clear sessions error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

export default router;