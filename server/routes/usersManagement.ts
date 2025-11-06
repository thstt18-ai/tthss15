import { Router } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { users } from '@shared/schema';
import { eq } from 'drizzle-orm';
import { db } from '../db';

const router = Router();

const requireAdmin = (req: any, res: any, next: any) => {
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

const createUserSchema = z.object({
  username: z.string().min(3, 'Username должен быть минимум 3 символа'),
  password: z.string().min(8, 'Password должен быть минимум 8 символов'),
  email: z.string().email('Неверный формат email'),
  firstName: z.string().min(1, 'Имя обязательно'),
  lastName: z.string().min(1, 'Фамилия обязательна'),
  role: z.enum(['user', 'admin']).default('user'),
});

router.get('/', requireAdmin, async (_req, res) => {
  try {
    const allUsers = await db.select({
      id: users.id,
      username: users.username,
      email: users.email,
      firstName: users.firstName,
      lastName: users.lastName,
      role: users.role,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
    }).from(users);

    res.json({ 
      success: true, 
      users: allUsers 
    });
  } catch (error: any) {
    console.error('Get users error:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

router.post('/create', requireAdmin, async (req, res) => {
  try {
    const { username, password, email, firstName, lastName, role } = createUserSchema.parse(req.body);

    const [existingUser] = await db
      .select()
      .from(users)
      .where(eq(users.username, username))
      .limit(1);

    if (existingUser) {
      return res.status(400).json({ 
        success: false, 
        error: 'Пользователь с таким username уже существует' 
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const [newUser] = await db.insert(users).values({
      username,
      passwordHash,
      email,
      firstName,
      lastName,
      role,
    }).returning({
      id: users.id,
      username: users.username,
      email: users.email,
      firstName: users.firstName,
      lastName: users.lastName,
      role: users.role,
    });

    res.json({ 
      success: true, 
      user: newUser 
    });
  } catch (error: any) {
    console.error('Create user error:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    if (id === req.session?.userId) {
      return res.status(400).json({ 
        success: false, 
        error: 'Нельзя удалить себя' 
      });
    }

    await db.delete(users).where(eq(users.id, id));

    res.json({ success: true });
  } catch (error: any) {
    console.error('Delete user error:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

const changeUserPasswordSchema = z.object({
  newPassword: z.string().min(6, 'Password должен быть минимум 6 символов'),
});

router.post('/:id/change-password', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { newPassword } = changeUserPasswordSchema.parse(req.body);

    const passwordHash = await bcrypt.hash(newPassword, 10);

    await db
      .update(users)
      .set({ 
        passwordHash,
        updatedAt: new Date(),
      })
      .where(eq(users.id, id));

    res.json({ success: true });
  } catch (error: any) {
    console.error('Change user password error:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

export default router;
