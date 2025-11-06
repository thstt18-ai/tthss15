import { ethers } from 'ethers';
import { getRpcUrl, getRpcFallbacks } from '../rpcEndpoints';
import { storage } from '../storage';

interface RpcConnectionHealth {
  url: string;
  chainId: number;
  isHealthy: boolean;
  lastCheck: number;
  blockNumber: number;
  latency: number;
  errorCount: number;
}

/**
 * RPC Connection Manager с автоматическим переподключением
 * - Постоянное активное подключение
 * - Автоматическая ротация при сбоях
 * - Только бесплатные RPC endpoints
 * - Health check каждые 30 секунд
 */
export class RpcConnectionManager {
  private static instance: RpcConnectionManager;
  
  private providers: Map<number, ethers.JsonRpcProvider> = new Map();
  private healthStatus: Map<string, RpcConnectionHealth> = new Map();
  private currentEndpointIndex: Map<number, number> = new Map();
  private healthCheckInterval: NodeJS.Timeout | null = null;
  
  private readonly HEALTH_CHECK_INTERVAL = 30000; // 30 seconds
  private readonly MAX_ERRORS_BEFORE_ROTATION = 3;
  private readonly LATENCY_THRESHOLD = 2000; // 2 seconds
  
  private constructor() {}
  
  static getInstance(): RpcConnectionManager {
    if (!RpcConnectionManager.instance) {
      RpcConnectionManager.instance = new RpcConnectionManager();
    }
    return RpcConnectionManager.instance;
  }

  /**
   * Запустить автоматический health check и переподключение
   */
  startAutoHealthCheck(userId: string): void {
    if (this.healthCheckInterval) {
      console.log('⚠️ Health check уже запущен');
      return;
    }

    console.log('🔍 Запуск автоматического RPC health check (каждые 30 сек)...');
    
    // Первоначальная проверка
    this.performHealthCheck(userId);
    
    // Периодическая проверка
    this.healthCheckInterval = setInterval(() => {
      this.performHealthCheck(userId);
    }, this.HEALTH_CHECK_INTERVAL);
  }

  /**
   * Остановить health check
   */
  stopAutoHealthCheck(): void {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
      this.healthCheckInterval = null;
      console.log('✅ RPC health check остановлен');
    }
  }

  /**
   * Получить провайдер с автоматическим failover
   */
  async getProvider(chainId: number): Promise<ethers.JsonRpcProvider> {
    const cachedProvider = this.providers.get(chainId);
    
    if (cachedProvider) {
      try {
        // Проверяем что провайдер работает
        await cachedProvider.getBlockNumber();
        return cachedProvider;
      } catch (error) {
        console.error(`❌ Cached provider failed for chain ${chainId}, rotating...`);
        this.providers.delete(chainId);
      }
    }

    // Создаём новое подключение
    return this.createNewProvider(chainId);
  }

  /**
   * Создать новый провайдер с текущим endpoint
   */
  private async createNewProvider(chainId: number): Promise<ethers.JsonRpcProvider> {
    const endpoints = getRpcFallbacks(chainId);
    const currentIndex = this.currentEndpointIndex.get(chainId) || 0;
    const rpcUrl = endpoints[currentIndex];

    console.log(`🔌 Подключение к RPC: ${rpcUrl} (chain ${chainId})`);

    const provider = new ethers.JsonRpcProvider(rpcUrl, chainId, {
      staticNetwork: ethers.Network.from(chainId),
      batchMaxCount: 1
    });

    // Проверяем подключение
    try {
      const blockNumber = await provider.getBlockNumber();
      console.log(`✅ RPC подключен: ${rpcUrl}, block: ${blockNumber}`);
      
      this.providers.set(chainId, provider);
      this.updateHealthStatus(rpcUrl, chainId, true, blockNumber, 0);
      
      return provider;
    } catch (error: any) {
      console.error(`❌ Failed to connect to ${rpcUrl}:`, error.message);
      
      // Переключаемся на следующий endpoint
      await this.rotateToNextEndpoint(chainId);
      
      // Рекурсивно пробуем следующий
      return this.createNewProvider(chainId);
    }
  }

  /**
   * Переключиться на следующий RPC endpoint
   */
  private async rotateToNextEndpoint(chainId: number): Promise<void> {
    const endpoints = getRpcFallbacks(chainId);
    const currentIndex = this.currentEndpointIndex.get(chainId) || 0;
    const nextIndex = (currentIndex + 1) % endpoints.length;
    
    this.currentEndpointIndex.set(chainId, nextIndex);
    
    const nextUrl = endpoints[nextIndex];
    console.log(`🔄 Ротация RPC для chain ${chainId}: ${nextUrl}`);
    
    // Удаляем старый провайдер из кэша
    this.providers.delete(chainId);
  }

  /**
   * Выполнить health check для всех провайдеров
   */
  private async performHealthCheck(userId: string): Promise<void> {
    const supportedChains = [137, 80002, 56, 42161, 43114]; // Polygon, Amoy, BSC, Arbitrum, Avalanche
    
    for (const chainId of supportedChains) {
      await this.checkChainHealth(chainId, userId);
    }
  }

  /**
   * Проверить здоровье конкретной сети
   */
  private async checkChainHealth(chainId: number, userId: string): Promise<void> {
    try {
      const provider = await this.getProvider(chainId);
      const startTime = Date.now();
      
      const blockNumber = await provider.getBlockNumber();
      const latency = Date.now() - startTime;
      
      const endpoints = getRpcFallbacks(chainId);
      const currentIndex = this.currentEndpointIndex.get(chainId) || 0;
      const currentUrl = endpoints[currentIndex];
      
      this.updateHealthStatus(currentUrl, chainId, true, blockNumber, latency);
      
      // Если latency слишком высокая, меняем RPC
      if (latency > this.LATENCY_THRESHOLD) {
        console.log(`⚠️ High latency (${latency}ms) on ${currentUrl}, rotating...`);
        await this.rotateToNextEndpoint(chainId);
      }
      
    } catch (error: any) {
      const endpoints = getRpcFallbacks(chainId);
      const currentIndex = this.currentEndpointIndex.get(chainId) || 0;
      const currentUrl = endpoints[currentIndex];
      
      console.error(`❌ Health check failed for chain ${chainId} (${currentUrl}):`, error.message);
      
      // Увеличиваем счётчик ошибок
      const healthKey = `${chainId}_${currentUrl}`;
      const health = this.healthStatus.get(healthKey);
      
      if (health) {
        health.errorCount++;
        health.isHealthy = false;
        
        // Если ошибок слишком много, меняем endpoint
        if (health.errorCount >= this.MAX_ERRORS_BEFORE_ROTATION) {
          console.log(`🔄 Too many errors (${health.errorCount}), rotating endpoint...`);
          await this.rotateToNextEndpoint(chainId);
          
          // Логируем проблему
          await storage.createActivityLog(userId, {
            type: 'system',
            level: 'warning',
            message: `RPC endpoint ${currentUrl} failed, rotated to next`,
            metadata: {
              chainId,
              url: currentUrl,
              errorCount: health.errorCount
            }
          });
        }
      }
    }
  }

  /**
   * Обновить health status для endpoint
   */
  private updateHealthStatus(
    url: string,
    chainId: number,
    isHealthy: boolean,
    blockNumber: number,
    latency: number
  ): void {
    const healthKey = `${chainId}_${url}`;
    
    this.healthStatus.set(healthKey, {
      url,
      chainId,
      isHealthy,
      lastCheck: Date.now(),
      blockNumber,
      latency,
      errorCount: isHealthy ? 0 : (this.healthStatus.get(healthKey)?.errorCount || 0)
    });
  }

  /**
   * Получить текущий health status всех подключений
   */
  getHealthStatus(): RpcConnectionHealth[] {
    return Array.from(this.healthStatus.values());
  }

  /**
   * Принудительно обновить все подключения
   */
  async refreshAllConnections(userId: string): Promise<void> {
    console.log('🔄 Принудительное обновление всех RPC подключений...');
    
    // Очищаем кэш провайдеров
    this.providers.clear();
    
    // Выполняем health check
    await this.performHealthCheck(userId);
    
    console.log('✅ Все RPC подключения обновлены');
  }

  /**
   * Получить текущий RPC URL для сети
   */
  getCurrentRpcUrl(chainId: number): string {
    const endpoints = getRpcFallbacks(chainId);
    const currentIndex = this.currentEndpointIndex.get(chainId) || 0;
    return endpoints[currentIndex];
  }
}

export const rpcConnectionManager = RpcConnectionManager.getInstance();
