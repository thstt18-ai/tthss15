# TZ: Развертывание без ручной подписи (Zero-Sign Deploy)

## Техническое задание для деплоя контрактов на Ethereum Mainnet с минимальными ручными действиями

---

## A. Предварительные требования

### Оборудование и ПО

- **Ledger Hardware Wallet** подключен через USB
- **Blind Signing** включен в настройках Ledger (Settings → Blind Signing → Enabled)
- **Ethereum App** версия v1.10+ установлена на Ledger
- **Ledger Live** закрыт (конфликт порта 9999, который используется для коммуникации)

### Переменные окружения

Создайте `.env` файл в корне проекта со следующими переменными:

```bash
# Ethereum Mainnet RPC
ETH_RPC_URL=https://eth-mainnet.g.alchemy.com/v2/YOUR_API_KEY

# Ledger Configuration
LEDGER_DERIVATION_PATH=m/44'/60'/0'/0/0
# или для другого аккаунта: m/44'/60'/0'/0/1

# Etherscan API для автоверификации
ETHERSCAN_API_KEY=YOUR_ETHERSCAN_API_KEY

# Gnosis Safe адрес для передачи владения (3-of-5 multisig)
GNOSIS_SAFE_ADDRESS=0xYourGnosisSafeAddress

# Flashbots для защиты от MEV (опционально)
FLASHBOTS_AUTH_KEY=YOUR_FLASHBOTS_KEY
```

### Проверка баланса

Убедитесь, что на адресе Ledger есть минимум **0.05 ETH** для оплаты газа:

```bash
npx hardhat run scripts/check-balance.ts --network mainnet
```

---

## B. Процесс деплоя (Zero-Sign)

### Шаг 1: Предварительный расчет адресов (off-chain)

Задача автоматически вычисляет адреса контрактов через CREATE2 **без отправки транзакции**:

```bash
npx hardhat auto-deploy --network mainnet --verify false
```

**Вывод:**
```
✨ Predicted ArbitrageExecutor Address: 0x1234...abcd
✨ Predicted FlashbotVault Address: 0x5678...ef01
✨ Predicted MetaTxRouter Address: 0x9abc...def2
```

### Шаг 2: Отправка газа на предсказанные адреса

Пользователь отправляет **0.05 ETH** на каждый предсказанный адрес для оплаты газа деплоя:

```bash
# Через MetaMask или любой кошелек
Send 0.05 ETH → 0x1234...abcd (ArbitrageExecutor)
Send 0.02 ETH → 0x5678...ef01 (FlashbotVault)
Send 0.01 ETH → 0x9abc...def2 (MetaTxRouter)
```

> **Примечание:** Это единственный момент, когда требуется ручная отправка ETH.

### Шаг 3: Деплой через CREATE2

Запустите деплой с автоверификацией:

```bash
npx hardhat auto-deploy --network mainnet --verify true --salt "tthss1-v1.0.0"
```

**Процесс:**
1. ✅ Задача транслирует CREATE2 деплой транзакцию
2. 🔐 Ledger подписывает транзакцию **один раз** (нажмите кнопку на Ledger для подтверждения)
3. 📡 Транзакция отправляется в Ethereum Mainnet
4. ⏳ Ожидание подтверждения (1-3 минуты)
5. ✅ Контракты задеплоены по предсказанным адресам
6. 📋 Автоматическая верификация исходного кода на Etherscan

**Вывод:**
```
✅ DEPLOYMENT COMPLETE
================================================================
Network: mainnet
ArbitrageExecutor: 0x1234...abcd ✓ Verified
FlashbotVault: 0x5678...ef01 ✓ Verified
MetaTxRouter: 0x9abc...def2 ✓ Verified
================================================================
```

### Шаг 4: Передача владения Gnosis Safe (3-of-5)

Задача автоматически передает владение контрактами мультисигу:

```bash
Transferring ownership to Gnosis Safe: 0xYourGnosisSafeAddress
✅ Ownership transferred
```

> **Безопасность:** После передачи владения, только Gnosis Safe (3-of-5 multisig) может обновлять контракты.

---

## C. План отката (Rollback)

### В случае ошибки или необходимости обновления

#### 1. Уничтожение текущей имплементации (только владелец)

```bash
npx hardhat run scripts/01-rollback.ts --network mainnet
```

**Что происходит:**
- Вызывается `selfdestruct` на старой имплементации контракта
- Средства возвращаются на адрес владельца
- Контракт становится неактивным

#### 2. Деплой новой версии (UUPS Upgradeable)

Поскольку используется паттерн UUPS (Universal Upgradeable Proxy Standard), деплой новой имплементации происходит с **тем же salt + 1**:

```bash
npx hardhat auto-deploy --network mainnet --salt "tthss1-v1.0.1"
```

**Важно:**
- Proxy адрес остается неизменным
- Пользователи продолжают взаимодействие с тем же адресом
- Обновляется только логика имплементации

### Процедура экстренного отката через Gnosis Safe

1. **Создание предложения (Proposal):**
   - 3 из 5 владельцев Gnosis Safe создают предложение на откат
   
2. **Голосование:**
   - Минимум 3 подписи для подтверждения

3. **Выполнение:**
   - Вызов `upgradeTo(newImplementationAddress)` на proxy контракте

---

## D. CI/CD Интеграция

### GitHub Actions: `.github/workflows/deploy.yml`

```yaml
name: Deploy to Mainnet

on:
  push:
    tags:
      - 'v*.*.*'  # Запуск только на тегированных релизах

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: production
    
    steps:
      - uses: actions/checkout@v3
      
      - name: Setup Node.js
        uses: actions/setup-node@v3
        with:
          node-version: '20'
      
      - name: Install dependencies
        run: npm ci
      
      - name: Compile contracts
        run: npx hardhat compile
        working-directory: ./contracts
      
      - name: Run tests
        run: npx hardhat test
        working-directory: ./contracts
      
      - name: Deploy via OpenZeppelin Defender Relay
        env:
          DEFENDER_TEAM_API_KEY: ${{ secrets.DEFENDER_TEAM_API_KEY }}
          DEFENDER_TEAM_SECRET_KEY: ${{ secrets.DEFENDER_TEAM_SECRET_KEY }}
          ETH_RPC_URL: ${{ secrets.ETH_RPC_URL }}
          ETHERSCAN_API_KEY: ${{ secrets.ETHERSCAN_API_KEY }}
        run: |
          npx hardhat auto-deploy --network mainnet --verify true
        working-directory: ./contracts
```

### Требования для GitHub Actions

- **2 одобрения (Approvals)** от ревьюеров перед деплоем
- **OpenZeppelin Defender Relay** используется для мета-транзакций (нет приватного ключа в CI)
- **Secrets** хранятся в GitHub Secrets (никогда не коммитятся в репозиторий)

### Настройка OpenZeppelin Defender Relay

1. Создайте Relayer на https://defender.openzeppelin.com
2. Получите API ключи:
   - `DEFENDER_TEAM_API_KEY`
   - `DEFENDER_TEAM_SECRET_KEY`
3. Добавьте их в GitHub Secrets
4. Relayer автоматически подпишет и отправит транзакции без раскрытия приватного ключа

---

## E. Безопасность

### Ключевые принципы

1. **Никогда не коммитьте приватные ключи** - используйте Ledger или Defender Relay
2. **CREATE2 для детерминизма** - адреса контрактов предсказуемы и верифицируемы
3. **Gnosis Safe (3-of-5 multisig)** - децентрализованное управление контрактами
4. **UUPS Upgradeable** - безопасные обновления с сохранением адреса proxy
5. **Etherscan верификация** - прозрачность исходного кода
6. **Flashbots** - защита от MEV атак при деплое

### Проверка безопасности перед деплоем

```bash
# Slither аудит
slither . --exclude-dependencies --exclude-informational --json slither-report.json

# Coverage тест
forge coverage --report lcov

# NPM аудит
npm audit --production
```

**Критерии готовности:**
- ✅ Slither: 0 High issues
- ✅ Coverage: ≥ 95%
- ✅ NPM Audit: 0 Critical vulnerabilities

---

## F. Итоговый чеклист

- [ ] Ledger подключен, blind-signing включен, ETH app v1.10+
- [ ] Ledger Live закрыт (порт 9999 свободен)
- [ ] `.env` файл настроен с корректными ключами
- [ ] Баланс Ledger ≥ 0.1 ETH для газа
- [ ] Gnosis Safe создан и настроен (3-of-5)
- [ ] Slither аудит пройден (0 High issues)
- [ ] Тесты пройдены с coverage ≥ 95%
- [ ] GitHub Actions настроен с 2 одобрениями
- [ ] OpenZeppelin Defender Relay настроен (для CI/CD)
- [ ] Предсказанные адреса контрактов проверены
- [ ] Деплой выполнен: `npx hardhat auto-deploy --network mainnet --verify true`
- [ ] Владение передано Gnosis Safe
- [ ] Контракты верифицированы на Etherscan

---

## G. Поддержка

При возникновении проблем:

1. **Проверьте логи:** `tail -f packages/ai-master/agent.log`
2. **GitHub Issues:** https://github.com/thstt18-ai/tthss1/issues
3. **Документация Hardhat:** https://hardhat.org/hardhat-runner/docs/getting-started
4. **OpenZeppelin Defender:** https://docs.openzeppelin.com/defender/

---

**Дата создания:** 04.11.2025  
**Версия:** v1.0.0-mainnet-ready  
**Автор:** DevOps Team
