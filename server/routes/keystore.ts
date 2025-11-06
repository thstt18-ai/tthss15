import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { db } from '../db';
import { keystores, users } from '@shared/schema';
import { eq } from 'drizzle-orm';

interface SessionRequest extends Request {
  session?: {
    userId?: string;
    username?: string;
  };
}

const router = Router();

const ALGORITHM = 'aes-256-gcm';
const KEY_LENGTH = 32;
const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;
const SALT_LENGTH = 64;

function deriveKey(password: string, salt: Buffer): Buffer {
  return crypto.pbkdf2Sync(password, salt, 100000, KEY_LENGTH, 'sha256');
}

function encryptPrivateKey(privateKey: string, password: string): {
  encrypted: string;
  salt: string;
  iv: string;
  authTag: string;
} {
  const salt = crypto.randomBytes(SALT_LENGTH);
  const key = deriveKey(password, salt);
  const iv = crypto.randomBytes(IV_LENGTH);

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  let encrypted = cipher.update(privateKey, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag();

  return {
    encrypted,
    salt: salt.toString('hex'),
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex'),
  };
}

function decryptPrivateKey(
  encrypted: string,
  password: string,
  salt: string,
  iv: string,
  authTag: string
): string {
  const key = deriveKey(password, Buffer.from(salt, 'hex'));
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(iv, 'hex'));
  decipher.setAuthTag(Buffer.from(authTag, 'hex'));

  let decrypted = decipher.update(encrypted, 'hex', 'utf8');
  decrypted += decipher.final('utf8');

  return decrypted;
}

const keystoreExportSchema = z.object({
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

const keystoreImportSchema = z.object({
  password: z.string().min(8, 'Password must be at least 8 characters'),
  privateKey: z.string().regex(/^0x[a-fA-F0-9]{64}$/, 'Invalid private key format'),
});

const keystoreDecryptSchema = z.object({
  password: z.string(),
});

router.get('/status', async (req: SessionRequest, res: Response) => {
  try {
    if (!req.session?.userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const [keystore] = await db
      .select()
      .from(keystores)
      .where(eq(keystores.userId, req.session.userId))
      .limit(1);

    res.json({
      hasKeystore: !!keystore,
      address: keystore?.address || null,
      createdAt: keystore?.createdAt || null,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/export', async (req: SessionRequest, res: Response) => {
  try {
    if (!req.session?.userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const result = keystoreExportSchema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ error: result.error.errors[0].message });
    }

    const { password } = result.data;

    const [keystore] = await db
      .select()
      .from(keystores)
      .where(eq(keystores.userId, req.session.userId))
      .limit(1);

    if (!keystore) {
      return res.status(404).json({ error: 'Keystore not found' });
    }

    const exportData = {
      version: 1,
      userId: keystore.userId,
      address: keystore.address,
      encrypted: keystore.encryptedKey,
      salt: keystore.salt,
      iv: keystore.iv,
      authTag: keystore.authTag,
      createdAt: keystore.createdAt,
    };

    const exportJson = JSON.stringify(exportData, null, 2);
    const exportBuffer = Buffer.from(exportJson, 'utf8');

    const encrypted = encryptPrivateKey(exportJson, password);

    res.json({
      success: true,
      keystoreData: {
        version: 1,
        encrypted: encrypted.encrypted,
        salt: encrypted.salt,
        iv: encrypted.iv,
        authTag: encrypted.authTag,
        address: keystore.address,
        exportedAt: new Date().toISOString(),
      },
      filename: `keystore-${keystore.address}-${Date.now()}.json`,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/import', async (req: SessionRequest, res: Response) => {
  try {
    if (!req.session?.userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const result = keystoreImportSchema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ error: result.error.errors[0].message });
    }

    const { password, privateKey } = result.data;

    let address: string;
    try {
      const { ethers } = await import('ethers');
      const wallet = new ethers.Wallet(privateKey);
      address = wallet.address;
    } catch (error) {
      return res.status(400).json({ error: 'Invalid private key' });
    }

    const encrypted = encryptPrivateKey(privateKey, password);

    const [existingKeystore] = await db
      .select()
      .from(keystores)
      .where(eq(keystores.userId, req.session.userId))
      .limit(1);

    if (existingKeystore) {
      await db
        .update(keystores)
        .set({
          address,
          encryptedKey: encrypted.encrypted,
          salt: encrypted.salt,
          iv: encrypted.iv,
          authTag: encrypted.authTag,
        })
        .where(eq(keystores.userId, req.session.userId));
    } else {
      await db.insert(keystores).values({
        userId: req.session.userId,
        address,
        encryptedKey: encrypted.encrypted,
        salt: encrypted.salt,
        iv: encrypted.iv,
        authTag: encrypted.authTag,
      });
    }

    res.json({
      success: true,
      address,
      message: 'Keystore imported successfully',
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/decrypt', async (req: SessionRequest, res: Response) => {
  try {
    if (!req.session?.userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const result = keystoreDecryptSchema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ error: result.error.errors[0].message });
    }

    const { password } = result.data;

    const [keystore] = await db
      .select()
      .from(keystores)
      .where(eq(keystores.userId, req.session.userId))
      .limit(1);

    if (!keystore) {
      return res.status(404).json({ error: 'Keystore not found' });
    }

    try {
      const privateKey = decryptPrivateKey(
        keystore.encryptedKey,
        password,
        keystore.salt,
        keystore.iv,
        keystore.authTag
      );

      res.json({
        success: true,
        privateKey,
        address: keystore.address,
      });
    } catch (error) {
      return res.status(401).json({ error: 'Invalid password' });
    }
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;