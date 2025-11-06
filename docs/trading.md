# 📘 Руководство по торговле

Полное руководство по развертыванию, настройке и запуску торгового бота для арбитража на DeFi рынках.

## 📋 Содержание

- [Введение](#введение)
- [Быстрый старт](#быстрый-старт)
- [Подробная инструкция](#подробная-инструкция)
- [Скрипты и команды](#скрипты-и-команды)
- [Безопасность](#безопасность)
- [Troubleshooting](#troubleshooting)

---

## 🎯 Введение

Этот торговый бот выполняет арбитражные операции на DeFi биржах с использованием:
- **1inch API v5.2** для получения лучших цен обмена
- **Aave V3 Flash Loans** для бесплатного заимствования капитала
- **EIP-1559** для оптимизации газа с 1% слиппейджем
- **CREATE2** для детерминированного развертывания контрактов
- **Автоматическая верификация** на Etherscan/Polygonscan

---

## 🚀 Быстрый старт

### 1. Установка зависимостей

```bash
npm install
```

### 2. Настройка переменных окружения

Создайте файл `.env` и добавьте:

```env
# Обязательные переменные
PRIVATE_KEY=ваш_приватный_ключ
POLYGON_RPC_URL=https://polygon-rpc.com
POLYGON_TESTNET_RPC_URL=https://rpc-amoy.polygon.technology
ONEINCH_API_KEY=ваш_api_ключ_1inch

# Опциональные переменные
POLYGONSCAN_API_KEY=ваш_api_ключ_polygonscan
ETHERSCAN_API_KEY=ваш_api_ключ_etherscan
ENABLE_LIVE_TRADING=false  # true для реальной торговли
ARBITRAGE_CONTRACT=адрес_развернутого_контракта
```

### 3. Запуск единого интерфейса

```bash
tsx scripts/trading.ts
```

Выберите действие из меню:
1. Развернуть контракт
2. Пополнить баланс
3. Вывести средства
4. Подготовить к торговле
5. Запустить симуляцию
6. Запустить реальную торговлю
7. Проверить статус

---

## 📖 Подробная инструкция

### Шаг 1: Развертывание контракта

#### Вариант А: Через единый интерфейс

```bash
tsx scripts/trading.ts
# Выберите "1" - Развернуть контракт
```

#### Вариант Б: Напрямую

```bash
# Testnet (Polygon Amoy)
tsx scripts/deploy-contract.ts amoy --verify

# Mainnet (Polygon)
tsx scripts/deploy-contract.ts polygon --verify

# Ethereum Mainnet
tsx scripts/deploy-contract.ts mainnet --verify --ledger
```

**Параметры:**
- `amoy` / `polygon` / `mainnet` - выбор сети
- `--verify` - автоматическая верификация на Etherscan
- `--ledger` - использование Ledger для подписи транзакций

**Результат:**
Адрес контракта будет сохранен в `deployment-info.json`

---

### Шаг 2: Пополнение баланса контракта

Для работы с flash loans контракту нужен минимальный баланс для покрытия комиссий.

#### Пополнение нативными токенами (MATIC/ETH)

```bash
tsx scripts/fund-contract.ts polygon 0xВАШ_АДРЕС_КОНТРАКТА 10
```

#### Пополнение ERC20 токенами (USDC, USDT и т.д.)

```bash
tsx scripts/fund-contract.ts polygon 0xВАШ_АДРЕС_КОНТРАКТА 1000 0xАДРЕС_ТОКЕНА
```

**Параметры:**
1. Сеть (`polygon`, `amoy`, `mainnet`)
2. Адрес контракта
3. Сумма
4. Адрес токена (опционально, для ERC20)

---

### Шаг 3: Подготовка к торговле

Проверка готовности системы:

```bash
tsx scripts/prepare-trading.ts polygon
```

**Что проверяется:**
- ✅ Переменные окружения
- ✅ Баланс кошелька
- ✅ Развертывание контракта
- ✅ Доступность Aave V3 Pool
- ✅ Конфигурация безопасности
- ✅ Лимиты рисков

---

### Шаг 4: Запуск торговли

#### 🎮 Режим симуляции (безопасный)

```bash
# Через единый интерфейс
tsx scripts/trading.ts
# Выберите "5" - Запустить торговлю (симуляция)

# Или напрямую
tsx scripts/start-trading.ts polygon
```

#### 🔴 Реальная торговля (с рисками!)

```bash
# ВНИМАНИЕ: Реальные транзакции и расходы!
tsx scripts/start-trading.ts polygon --live
```

**Требования для реальной торговли:**
- ✅ `ENABLE_LIVE_TRADING=true` в `.env`
- ✅ Достаточный баланс для gas (минимум 1 MATIC или 0.1 ETH)
- ✅ 1inch API ключ настроен
- ✅ Контракт развернут и авторизован

---

### Шаг 5: Вывод средств

Вывод всех средств:

```bash
tsx scripts/withdraw-funds.ts polygon 0xАДРЕС_КОНТРАКТА 0xАДРЕС_ПОЛУЧАТЕЛЯ
```

Вывод определенной суммы:

```bash
tsx scripts/withdraw-funds.ts polygon 0xАДРЕС_КОНТРАКТА 0xАДРЕС_ПОЛУЧАТЕЛЯ 5
```

Вывод ERC20 токенов:

```bash
tsx scripts/withdraw-funds.ts polygon 0xАДРЕС_КОНТРАКТА 0xАДРЕС_ПОЛУЧАТЕЛЯ 1000 0xАДРЕС_ТОКЕНА
```

---

## 🔧 Скрипты и команды

### Основные скрипты

| Скрипт | Описание | Команда |
|--------|----------|---------|
| `trading.ts` | Единый интерфейс управления | `tsx scripts/trading.ts` |
| `deploy-contract.ts` | Развертывание контракта | `tsx scripts/deploy-contract.ts [network] [--verify] [--ledger]` |
| `fund-contract.ts` | Пополнение баланса | `tsx scripts/fund-contract.ts [network] [contract] [amount] [token]` |
| `withdraw-funds.ts` | Вывод средств | `tsx scripts/withdraw-funds.ts [network] [contract] [recipient] [amount] [token]` |
| `prepare-trading.ts` | Подготовка к торговле | `tsx scripts/prepare-trading.ts [network]` |
| `start-trading.ts` | Запуск торговли | `tsx scripts/start-trading.ts [network] [--live]` |

### NPM команды

```bash
# Запуск сервера разработки
npm run dev

# Компиляция контрактов
npm run contract:compile

# Развертывание на testnet
npm run auto-deploy:amoy

# Развертывание на mainnet
npm run auto-deploy:polygon

# Проверка статуса
curl http://localhost:5000/api/bot/status

# Остановка бота
curl -X POST http://localhost:5000/api/bot/stop
```

---

## 🛡️ Безопасность

### Лимиты по умолчанию

```javascript
{
  maxDailyLoss: $50,           // Макс. дневной убыток
  maxSlippage: 0.5%,           // Макс. проскальзывание
  maxGasPrice: 60 Gwei,        // Макс. цена газа
  minProfitAfterGas: $1,       // Мин. прибыль после газа
  maxPositionSize: $100,       // Макс. размер позиции
  equityDrawdownStop: 10%      // Стоп при просадке капитала
}
```

### Конфигурация безопасности

Файл `server/configLoader.ts`:

```typescript
export const config = {
  enableLiveTrading: process.env.ENABLE_LIVE_TRADING === 'true',
  maxPositionSizeUsd: 15000,
  dailyLossLimitUsd: 300,
  maxSingleLossUsd: 75,
  minMaticReserve: 2,
  maxSlippagePercent: 0.8,
  txDeadlineSeconds: 180,
  checkRevertBeforeSend: true,
  singleApproveMode: true,
};
```

### Автоматическая остановка

Бот автоматически останавливается при:
- 💸 Достижении дневного лимита убытков
- 📉 Просадке капитала более чем на 10%
- ⛽ Превышении максимальной цены газа
- ⚠️ Критических ошибках в контракте

---

## 🔍 Мониторинг

### Dashboard

Откройте в браузере: `http://localhost:5000`

**Доступные разделы:**
- 📊 **Dashboard** - Общая статистика
- 💹 **Trade** - Мониторинг сделок
- ⚙️ **Settings** - Настройки бота
- 📝 **Logs** - Журнал событий
- 💰 **Wallet** - Баланс кошелька
- 📈 **Transactions** - История транзакций

### API Endpoints

```bash
# Статус бота
GET http://localhost:5000/api/bot/status

# Запуск бота
POST http://localhost:5000/api/bot/start

# Остановка бота
POST http://localhost:5000/api/bot/stop

# Баланс кошелька
GET http://localhost:5000/api/wallet/balance

# Арбитражные возможности
GET http://localhost:5000/api/scanner/opportunities

# Текущая цена газа
GET http://localhost:5000/api/gas/current

# Здоровье системы
GET http://localhost:5000/api/health/metrics
```

---

## ❗ Troubleshooting

### Проблема: Контракт не разворачивается

**Решение:**
```bash
# Проверьте баланс
tsx scripts/prepare-trading.ts amoy

# Убедитесь, что PRIVATE_KEY настроен
echo $PRIVATE_KEY

# Попробуйте с явной верификацией
tsx scripts/deploy-contract.ts amoy --verify
```

### Проблема: "1inch API key not configured"

**Решение:**
```bash
# Получите бесплатный API ключ на https://portal.1inch.dev/
# Добавьте в .env:
echo "ONEINCH_API_KEY=ваш_ключ" >> .env

# Перезапустите сервер
npm run dev
```

### Проблема: "Gas price too high"

**Решение:**
```bash
# Увеличьте лимит в Settings → Trading Parameters
# Или подождите снижения цены газа

# Проверить текущую цену газа:
curl http://localhost:5000/api/gas/current
```

### Проблема: "Insufficient balance"

**Решение:**
```bash
# Пополните баланс кошелька
# Polygon: отправьте MATIC на ваш адрес
# Ethereum: отправьте ETH на ваш адрес

# Или пополните баланс контракта:
tsx scripts/fund-contract.ts polygon 0xВАШ_КОНТРАКТ 10
```

### Проблема: Бот не запускается

**Решение:**
```bash
# Проверьте логи
tail -f logs/trades_$(date +%Y-%m-%d).csv

# Убедитесь, что сервер запущен
curl http://localhost:5000/api/health/metrics

# Перезапустите сервер
npm run dev
```

---

## 📚 Дополнительные ресурсы

- [1inch API Documentation](https://docs.1inch.io/)
- [Aave V3 Documentation](https://docs.aave.com/developers/v/2.0/)
- [Hardhat Documentation](https://hardhat.org/docs)
- [Ethers.js Documentation](https://docs.ethers.org/v6/)

---

## 🎓 Обучение

### Рекомендуемая последовательность:

1. **Начните с testnet** (Polygon Amoy)
   - Разверните контракт
   - Протестируйте все функции
   - Запустите симуляцию на 24 часа

2. **Изучите метрики**
   - Отслеживайте прибыльность
   - Анализируйте газ
   - Оптимизируйте параметры

3. **Подготовьтесь к mainnet**
   - Проверьте чеклист (см. `docs/checklist.md`)
   - Убедитесь в стабильности
   - Настройте лимиты безопасности

4. **Запустите на mainnet**
   - Начните с малых сумм
   - Постоянно мониторьте
   - Масштабируйте постепенно

---

## ⚠️ Дисклеймер

Торговля криптовалютами сопряжена с высокими рисками. Этот бот предоставляется "как есть" без каких-либо гарантий. Всегда:

- ✅ Тестируйте на testnet перед mainnet
- ✅ Начинайте с малых сумм
- ✅ Постоянно мониторьте систему
- ✅ Используйте только те средства, которые можете позволить себе потерять
- ✅ Настройте строгие лимиты безопасности

---

## 📞 Поддержка

При возникновении проблем:
1. Проверьте раздел [Troubleshooting](#troubleshooting)
2. Изучите логи: `tail -f logs/trades_*.csv`
3. Проверьте статус: `curl http://localhost:5000/api/bot/status`
4. Ознакомьтесь с чеклистом: `docs/checklist.md`

---

**Удачной торговли! 🚀**
