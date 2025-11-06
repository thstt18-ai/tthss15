import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { 
  ChevronLeft, 
  ChevronRight, 
  TrendingUp, 
  Activity, 
  DollarSign, 
  Wallet,
  Grid3x3,
  Clock,
  Zap,
  Scale
} from "lucide-react";

type Strategy = "grid" | "twap" | "momentum" | "delta_neutral" | null;

interface StrategyConfig {
  type: Strategy;
  strategyId?: number;
  investmentUsdt: number;
  withdrawMode: boolean;
  
  gridLowerBoundPercent?: number;
  gridUpperBoundPercent?: number;
  gridCount?: number;
  
  twapParts?: number;
  twapIntervalSec?: number;
  
  momentumTrendThresholdPercent?: number;
  momentumStopLossPercent?: number;
  
  deltaNeutralLongPercent?: number;
  deltaNeutralShortPercent?: number;
  deltaNeutralRebalanceThresholdPercent?: number;
}

export default function MetaMaskOffice() {
  const [currentStep, setCurrentStep] = useState(1);
  const [strategyConfig, setStrategyConfig] = useState<StrategyConfig>({
    type: null,
    investmentUsdt: 0,
    withdrawMode: false,
  });

  const steps = [
    { id: 1, name: "Выбор стратегии", icon: TrendingUp },
    { id: 2, name: "Торговля", icon: Activity },
    { id: 3, name: "Дальнейшая торговля", icon: DollarSign },
    { id: 4, name: "Вывод профита", icon: Wallet },
  ];

  const progressPercent = (currentStep / steps.length) * 100;

  const goToNextStep = () => {
    if (currentStep < steps.length) {
      setCurrentStep(currentStep + 1);
    }
  };

  const goToPrevStep = () => {
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800 p-6">
      <div className="max-w-7xl mx-auto">
        <div className="mb-8">
          <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-2">
            MetaMask Office
          </h1>
          <p className="text-gray-600 dark:text-gray-400">
            Полный цикл торговли от выбора стратегии до вывода профита
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* Левое меню */}
          <div className="lg:col-span-1">
            <Card className="sticky top-6">
              <CardHeader>
                <CardTitle className="text-lg">Навигация</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {steps.map((step) => {
                  const Icon = step.icon;
                  const isActive = currentStep === step.id;
                  const isCompleted = currentStep > step.id;
                  
                  return (
                    <button
                      key={step.id}
                      onClick={() => setCurrentStep(step.id)}
                      className={`w-full flex items-center gap-3 p-3 rounded-lg transition-all ${
                        isActive
                          ? "bg-primary text-primary-foreground"
                          : isCompleted
                          ? "bg-green-100 dark:bg-green-900 text-green-900 dark:text-green-100"
                          : "bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700"
                      }`}
                      data-testid={`nav-step-${step.id}`}
                    >
                      <Icon className="w-5 h-5" />
                      <span className="text-sm font-medium">{step.name}</span>
                    </button>
                  );
                })}
              </CardContent>
            </Card>
          </div>

          {/* Центральная часть - Визард */}
          <div className="lg:col-span-2">
            <Card className="min-h-[600px]">
              <CardHeader>
                <div className="mb-4">
                  <Progress value={progressPercent} className="h-2" data-testid="progress-bar" />
                  <div className="flex justify-between items-center mt-2">
                    <span className="text-sm text-gray-600 dark:text-gray-400">
                      Шаг {currentStep} из {steps.length}
                    </span>
                    <span className="text-sm font-medium text-primary">
                      {progressPercent.toFixed(0)}%
                    </span>
                  </div>
                </div>
                <CardTitle>{steps[currentStep - 1].name}</CardTitle>
                <CardDescription>
                  Следуйте инструкциям для настройки торговой стратегии
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Tabs value={`step${currentStep}`} className="w-full">
                  <TabsContent value="step1" className="mt-4">
                    <StepOne 
                      strategyConfig={strategyConfig}
                      setStrategyConfig={setStrategyConfig}
                    />
                  </TabsContent>
                  <TabsContent value="step2" className="mt-4">
                    <StepTwo 
                      strategyConfig={strategyConfig}
                      setStrategyConfig={setStrategyConfig}
                    />
                  </TabsContent>
                  <TabsContent value="step3" className="mt-4">
                    <StepThree 
                      strategyConfig={strategyConfig}
                      setStrategyConfig={setStrategyConfig}
                    />
                  </TabsContent>
                  <TabsContent value="step4" className="mt-4">
                    <StepFour 
                      strategyConfig={strategyConfig}
                    />
                  </TabsContent>
                </Tabs>

                {/* Навигация */}
                <div className="flex justify-between mt-8 pt-6 border-t">
                  <Button
                    variant="outline"
                    onClick={goToPrevStep}
                    disabled={currentStep === 1}
                    data-testid="button-prev"
                  >
                    <ChevronLeft className="w-4 h-4 mr-2" />
                    Назад
                  </Button>
                  <Button
                    onClick={goToNextStep}
                    disabled={currentStep === steps.length}
                    data-testid="button-next"
                  >
                    {currentStep === steps.length ? "Завершить" : "Далее"}
                    <ChevronRight className="w-4 h-4 ml-2" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Правый блок - Live Analytics */}
          <div className="lg:col-span-1">
            <LiveAnalytics strategyConfig={strategyConfig} />
          </div>
        </div>
      </div>
    </div>
  );
}

function StepOne({ strategyConfig, setStrategyConfig }: { 
  strategyConfig: StrategyConfig; 
  setStrategyConfig: (config: StrategyConfig) => void;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedStrategy, setSelectedStrategy] = useState<Strategy>(null);

  const strategies = [
    {
      type: "grid" as Strategy,
      name: "Grid Trading",
      icon: Grid3x3,
      description: "Автоматическое размещение лимит-ордеров в диапазоне цен",
      apy: "15-25%",
      risk: "Низкий",
      color: "bg-blue-500"
    },
    {
      type: "twap" as Strategy,
      name: "TWAP",
      icon: Clock,
      description: "Time-Weighted Average Price - усреднение цены входа",
      apy: "8-12%",
      risk: "Очень низкий",
      color: "bg-green-500"
    },
    {
      type: "momentum" as Strategy,
      name: "Momentum",
      icon: Zap,
      description: "Торговля по импульсу - ловим сильные движения рынка",
      apy: "30-50%",
      risk: "Высокий",
      color: "bg-orange-500"
    },
    {
      type: "delta_neutral" as Strategy,
      name: "Delta-Neutral",
      icon: Scale,
      description: "Хеджирование позиций - прибыль от волатильности",
      apy: "10-18%",
      risk: "Средний",
      color: "bg-purple-500"
    }
  ];

  const openStrategyDialog = (type: Strategy) => {
    setSelectedStrategy(type);
    setDialogOpen(true);
  };

  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold mb-4">Выберите торговую стратегию</h3>
      <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
        Каждая стратегия имеет свои особенности и уровень риска
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {strategies.map((strategy) => {
          const Icon = strategy.icon;
          const isSelected = strategyConfig.type === strategy.type;
          
          return (
            <Card 
              key={strategy.type}
              className={`cursor-pointer transition-all hover:shadow-lg ${
                isSelected ? "ring-2 ring-primary" : ""
              }`}
              onClick={() => openStrategyDialog(strategy.type)}
              data-testid={`card-strategy-${strategy.type}`}
            >
              <CardHeader>
                <div className="flex items-center gap-3">
                  <div className={`p-3 rounded-lg ${strategy.color} text-white`}>
                    <Icon className="w-6 h-6" />
                  </div>
                  <div>
                    <CardTitle className="text-lg">{strategy.name}</CardTitle>
                    <CardDescription className="text-xs">
                      APY: <span className="font-bold text-green-600">{strategy.apy}</span>
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">
                  {strategy.description}
                </p>
                <div className="flex justify-between items-center">
                  <span className="text-xs text-gray-500">Риск: {strategy.risk}</span>
                  <Button size="sm" variant="outline" data-testid={`button-configure-${strategy.type}`}>
                    Настроить
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg" data-testid="dialog-strategy-config">
          <DialogHeader>
            <DialogTitle>Настройка стратегии {selectedStrategy}</DialogTitle>
            <DialogDescription>
              Введите параметры для стратегии {selectedStrategy}
            </DialogDescription>
          </DialogHeader>
          
          {selectedStrategy === "grid" && (
            <GridStrategyForm 
              config={strategyConfig}
              onSave={(config) => {
                setStrategyConfig(config);
                setDialogOpen(false);
              }}
            />
          )}
          {selectedStrategy === "twap" && (
            <TWAPStrategyForm 
              config={strategyConfig}
              onSave={(config) => {
                setStrategyConfig(config);
                setDialogOpen(false);
              }}
            />
          )}
          {selectedStrategy === "momentum" && (
            <MomentumStrategyForm 
              config={strategyConfig}
              onSave={(config) => {
                setStrategyConfig(config);
                setDialogOpen(false);
              }}
            />
          )}
          {selectedStrategy === "delta_neutral" && (
            <DeltaNeutralStrategyForm 
              config={strategyConfig}
              onSave={(config) => {
                setStrategyConfig(config);
                setDialogOpen(false);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function GridStrategyForm({ config, onSave }: {
  config: StrategyConfig;
  onSave: (config: StrategyConfig) => void;
}) {
  const [lowerBound, setLowerBound] = useState(config.gridLowerBoundPercent || 2);
  const [upperBound, setUpperBound] = useState(config.gridUpperBoundPercent || 5);
  const [gridCount, setGridCount] = useState(config.gridCount || 10);
  const [investment, setInvestment] = useState(config.investmentUsdt || 100);

  const handleSave = () => {
    onSave({
      ...config,
      type: "grid",
      gridLowerBoundPercent: lowerBound,
      gridUpperBoundPercent: upperBound,
      gridCount,
      investmentUsdt: investment
    });
  };

  return (
    <div className="space-y-4">
      <div>
        <Label htmlFor="grid-lower">Lower Bound %</Label>
        <Input 
          id="grid-lower"
          type="number" 
          value={lowerBound}
          onChange={(e) => setLowerBound(Number(e.target.value))}
          data-testid="input-grid-lower"
        />
      </div>
      <div>
        <Label htmlFor="grid-upper">Upper Bound %</Label>
        <Input 
          id="grid-upper"
          type="number" 
          value={upperBound}
          onChange={(e) => setUpperBound(Number(e.target.value))}
          data-testid="input-grid-upper"
        />
      </div>
      <div>
        <Label htmlFor="grid-count">Grid Count (5-20)</Label>
        <Input 
          id="grid-count"
          type="number" 
          min="5" 
          max="20" 
          value={gridCount}
          onChange={(e) => setGridCount(Number(e.target.value))}
          data-testid="input-grid-count"
        />
      </div>
      <div>
        <Label htmlFor="grid-investment">Investment USDT</Label>
        <Input 
          id="grid-investment"
          type="number" 
          min="1" 
          value={investment}
          onChange={(e) => setInvestment(Number(e.target.value))}
          data-testid="input-investment"
        />
        <p className="text-xs text-gray-500 mt-1">Gas: ~$0.001 MATIC</p>
      </div>
      <Button onClick={handleSave} className="w-full" data-testid="button-save-strategy">
        Сохранить
      </Button>
    </div>
  );
}

function TWAPStrategyForm({ config, onSave }: {
  config: StrategyConfig;
  onSave: (config: StrategyConfig) => void;
}) {
  const [parts, setParts] = useState(config.twapParts || 10);
  const [intervalSec, setIntervalSec] = useState(config.twapIntervalSec || 30);
  const [investment, setInvestment] = useState(config.investmentUsdt || 100);

  const handleSave = () => {
    onSave({
      ...config,
      type: "twap",
      twapParts: parts,
      twapIntervalSec: intervalSec,
      investmentUsdt: investment
    });
  };

  return (
    <div className="space-y-4">
      <div>
        <Label htmlFor="twap-parts">Parts</Label>
        <Input 
          id="twap-parts"
          type="number" 
          value={parts}
          onChange={(e) => setParts(Number(e.target.value))}
          data-testid="input-twap-parts"
        />
      </div>
      <div>
        <Label htmlFor="twap-interval">Interval (seconds)</Label>
        <Input 
          id="twap-interval"
          type="number" 
          value={intervalSec}
          onChange={(e) => setIntervalSec(Number(e.target.value))}
          data-testid="input-twap-interval"
        />
      </div>
      <div>
        <Label htmlFor="twap-investment">Investment USDT</Label>
        <Input 
          id="twap-investment"
          type="number" 
          min="1" 
          value={investment}
          onChange={(e) => setInvestment(Number(e.target.value))}
          data-testid="input-investment"
        />
        <p className="text-xs text-gray-500 mt-1">Gas: ~$0.001 MATIC</p>
      </div>
      <Button onClick={handleSave} className="w-full" data-testid="button-save-strategy">
        Сохранить
      </Button>
    </div>
  );
}

function MomentumStrategyForm({ config, onSave }: {
  config: StrategyConfig;
  onSave: (config: StrategyConfig) => void;
}) {
  const [trendThreshold, setTrendThreshold] = useState(config.momentumTrendThresholdPercent || 1);
  const [stopLoss, setStopLoss] = useState(config.momentumStopLossPercent || 2);
  const [investment, setInvestment] = useState(config.investmentUsdt || 100);

  const handleSave = () => {
    onSave({
      ...config,
      type: "momentum",
      momentumTrendThresholdPercent: trendThreshold,
      momentumStopLossPercent: stopLoss,
      investmentUsdt: investment
    });
  };

  return (
    <div className="space-y-4">
      <div>
        <Label htmlFor="momentum-trend">Trend Threshold %</Label>
        <Input 
          id="momentum-trend"
          type="number" 
          value={trendThreshold}
          onChange={(e) => setTrendThreshold(Number(e.target.value))}
          data-testid="input-momentum-trend"
        />
      </div>
      <div>
        <Label htmlFor="momentum-stoploss">Stop Loss %</Label>
        <Input 
          id="momentum-stoploss"
          type="number" 
          value={stopLoss}
          onChange={(e) => setStopLoss(Number(e.target.value))}
          data-testid="input-momentum-stoploss"
        />
      </div>
      <div>
        <Label htmlFor="momentum-investment">Investment USDT</Label>
        <Input 
          id="momentum-investment"
          type="number" 
          min="1" 
          value={investment}
          onChange={(e) => setInvestment(Number(e.target.value))}
          data-testid="input-investment"
        />
        <p className="text-xs text-gray-500 mt-1">Gas: ~$0.001 MATIC</p>
      </div>
      <Button onClick={handleSave} className="w-full" data-testid="button-save-strategy">
        Сохранить
      </Button>
    </div>
  );
}

function DeltaNeutralStrategyForm({ config, onSave }: {
  config: StrategyConfig;
  onSave: (config: StrategyConfig) => void;
}) {
  const [longPercent, setLongPercent] = useState(config.deltaNeutralLongPercent || 50);
  const [shortPercent, setShortPercent] = useState(config.deltaNeutralShortPercent || 50);
  const [rebalanceThreshold, setRebalanceThreshold] = useState(config.deltaNeutralRebalanceThresholdPercent || 5);
  const [investment, setInvestment] = useState(config.investmentUsdt || 100);

  const handleSave = () => {
    onSave({
      ...config,
      type: "delta_neutral",
      deltaNeutralLongPercent: longPercent,
      deltaNeutralShortPercent: shortPercent,
      deltaNeutralRebalanceThresholdPercent: rebalanceThreshold,
      investmentUsdt: investment
    });
  };

  return (
    <div className="space-y-4">
      <div>
        <Label htmlFor="delta-long">Long %</Label>
        <Input 
          id="delta-long"
          type="number" 
          value={longPercent}
          onChange={(e) => setLongPercent(Number(e.target.value))}
          data-testid="input-delta-long"
        />
      </div>
      <div>
        <Label htmlFor="delta-short">Short %</Label>
        <Input 
          id="delta-short"
          type="number" 
          value={shortPercent}
          onChange={(e) => setShortPercent(Number(e.target.value))}
          data-testid="input-delta-short"
        />
      </div>
      <div>
        <Label htmlFor="delta-rebalance">Rebalance Threshold %</Label>
        <Input 
          id="delta-rebalance"
          type="number" 
          value={rebalanceThreshold}
          onChange={(e) => setRebalanceThreshold(Number(e.target.value))}
          data-testid="input-delta-rebalance"
        />
      </div>
      <div>
        <Label htmlFor="delta-investment">Investment USDT</Label>
        <Input 
          id="delta-investment"
          type="number" 
          min="1" 
          value={investment}
          onChange={(e) => setInvestment(Number(e.target.value))}
          data-testid="input-investment"
        />
        <p className="text-xs text-gray-500 mt-1">Gas: ~$0.001 MATIC</p>
      </div>
      <Button onClick={handleSave} className="w-full" data-testid="button-save-strategy">
        Сохранить
      </Button>
    </div>
  );
}

function StepTwo({ strategyConfig, setStrategyConfig }: { 
  strategyConfig: StrategyConfig; 
  setStrategyConfig: (config: StrategyConfig) => void;
}) {
  const { toast } = useToast();

  const executeMutation = useMutation({
    mutationFn: async (data: any) => {
      return await apiRequest('/api/office/execute', {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },
    onSuccess: () => {
      toast({
        title: "✅ Успех!",
        description: "Стратегия запущена. Переходите к следующему шагу.",
      });
      queryClient.invalidateQueries({ queryKey: ['/api/office/analytics'] });
    },
    onError: () => {
      toast({
        title: "Ошибка",
        description: "Не удалось выполнить стратегию",
        variant: "destructive",
      });
    },
  });

  const saveStrategyMutation = useMutation({
    mutationFn: async (data: any) => {
      return await apiRequest('/api/office/strategies', {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },
  });

  const handleExecuteStrategy = async () => {
    if (!strategyConfig.type) {
      toast({
        title: "Ошибка",
        description: "Сначала выберите стратегию на Шаге 1",
        variant: "destructive",
      });
      return;
    }

    toast({
      title: "Подпись EIP-712",
      description: "Откройте MetaMask для подписи транзакции (0 MATIC gas)",
    });

    let strategyId = strategyConfig.strategyId;
    
    if (!strategyId) {
      const newStrategy = await saveStrategyMutation.mutateAsync({
        userId: 'demo-user-1',
        strategyType: strategyConfig.type,
        config: strategyConfig,
        status: 'active',
      });
      strategyId = newStrategy.id;
      setStrategyConfig({ ...strategyConfig, strategyId });
    }

    await new Promise((resolve) => setTimeout(resolve, 500));

    executeMutation.mutate({
      strategyId,
      userId: 'demo-user-1',
      status: 'success',
      profitUsdc: 0,
      gasSpentUsdc: 0,
      txHash: `0x${Math.random().toString(16).substring(2, 66)}`,
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold mb-2">Настройка торговли</h3>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Выберите куда поступит профит и подпишите транзакцию
        </p>
      </div>

      <div className="space-y-4 p-4 bg-gray-50 dark:bg-gray-900 rounded-lg">
        <Label className="text-base font-semibold">Куда поступит профит?</Label>
        <RadioGroup
          value={strategyConfig.withdrawMode ? "metamask" : "vault"}
          onValueChange={(value) => 
            setStrategyConfig({ ...strategyConfig, withdrawMode: value === "metamask" })
          }
        >
          <div className="flex items-center space-x-2" data-testid="radio-withdraw-metamask">
            <RadioGroupItem value="metamask" id="metamask" />
            <Label htmlFor="metamask" className="cursor-pointer">
              Вывести профит на мой MetaMask
              <span className="block text-xs text-gray-500">Требуется ≥ 0.02 MATIC на балансе</span>
            </Label>
          </div>
          <div className="flex items-center space-x-2" data-testid="radio-withdraw-vault">
            <RadioGroupItem value="vault" id="vault" />
            <Label htmlFor="vault" className="cursor-pointer">
              Оставить в Vault для стратегий
              <span className="block text-xs text-gray-500">Реинвестируется автоматически</span>
            </Label>
          </div>
        </RadioGroup>
      </div>

      {strategyConfig.type && (
        <div className="p-4 border rounded-lg">
          <h4 className="font-semibold mb-2">Выбранная стратегия: {strategyConfig.type}</h4>
          <div className="text-sm text-gray-600 dark:text-gray-400 space-y-1">
            <p>Инвестиция: {strategyConfig.investmentUsdt} USDT</p>
            <p>Режим вывода: {strategyConfig.withdrawMode ? "MetaMask" : "Vault"}</p>
          </div>
        </div>
      )}

      <Button 
        onClick={handleExecuteStrategy} 
        disabled={executeMutation.isPending || !strategyConfig.type}
        className="w-full"
        data-testid="button-execute-strategy"
      >
        {executeMutation.isPending ? "Выполняется..." : "Подписать и запустить стратегию"}
      </Button>

      <div className="text-xs text-gray-500 text-center">
        Meta-транзакция через Biconomy • Gas оплачивает релеер • Вы платите 0 MATIC
      </div>
    </div>
  );
}

function StepThree({ strategyConfig, setStrategyConfig }: { 
  strategyConfig: StrategyConfig; 
  setStrategyConfig: (config: StrategyConfig) => void;
}) {
  const { toast } = useToast();
  const [isPaused, setIsPaused] = useState(false);

  const handlePause = () => {
    setIsPaused(!isPaused);
    toast({
      title: isPaused ? "Возобновлено" : "Пауза",
      description: isPaused ? "Авто-реинвест возобновлён" : "Авто-реинвест приостановлен",
    });
  };

  const handleStop = () => {
    toast({
      title: "Остановлено",
      description: "Стратегия остановлена. Профит можно вывести на Шаге 4.",
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold mb-2">Дальнейшая торговля</h3>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Настройте автоматический перезапуск стратегии
        </p>
      </div>

      <div className="space-y-4 p-4 bg-gray-50 dark:bg-gray-900 rounded-lg">
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <Label className="text-base">Авто-реинвест</Label>
            <p className="text-xs text-gray-500">
              Повторяет стратегию каждые 30 мин с теми же параметрами
            </p>
          </div>
          <Switch
            checked={!isPaused}
            onCheckedChange={() => setIsPaused(!isPaused)}
            data-testid="switch-auto-reinvest"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Button 
          variant="outline" 
          onClick={handlePause}
          data-testid="button-pause"
        >
          {isPaused ? "Возобновить" : "Пауза"}
        </Button>
        <Button 
          variant="outline"
          onClick={handleStop}
          data-testid="button-stop"
        >
          Остановить
        </Button>
      </div>

      <div className="p-4 border rounded-lg space-y-2">
        <h4 className="font-semibold">Статистика</h4>
        <div className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <span className="text-gray-500">Выполнено циклов:</span>
            <p className="font-semibold">0</p>
          </div>
          <div>
            <span className="text-gray-500">Профит в Vault:</span>
            <p className="font-semibold text-green-600">+$0.00</p>
          </div>
        </div>
      </div>

      <div className="text-xs text-gray-500">
        📱 Telegram-уведомления: PnL ≥ 10 USDT или health-factor < 1.1
      </div>
    </div>
  );
}

function StepFour({ strategyConfig }: { 
  strategyConfig: StrategyConfig;
}) {
  const { toast } = useToast();
  
  const { data: analytics } = useQuery({
    queryKey: ['/api/office/analytics'],
    queryFn: async () => {
      const response = await fetch('/api/office/analytics?userId=demo-user-1');
      return response.json();
    },
  });

  const totalProfit = analytics?.totalPnl || 0;

  const withdrawMutation = useMutation({
    mutationFn: async (amount: number) => {
      return await apiRequest('/api/office/withdraw', {
        method: 'POST',
        body: JSON.stringify({ userId: 'demo-user-1', amount }),
      });
    },
    onSuccess: (data: any) => {
      toast({
        title: "✅ Профит выведен",
        description: `${data.amount} USDC пришли на ваш MetaMask`,
      });
      queryClient.invalidateQueries({ queryKey: ['/api/office/analytics'] });
    },
    onError: () => {
      toast({
        title: "Ошибка",
        description: "Не удалось вывести профит",
        variant: "destructive",
      });
    },
  });

  const handleWithdraw = async () => {
    if (totalProfit === 0) {
      toast({
        title: "Нет профита",
        description: "Пока нет профита для вывода. Дождитесь выполнения стратегии.",
        variant: "destructive",
      });
      return;
    }

    toast({
      title: "Вывод профита",
      description: "Подтвердите транзакцию в MetaMask (gas ~0.001 MATIC)",
    });

    await new Promise((resolve) => setTimeout(resolve, 1000));
    
    withdrawMutation.mutate(totalProfit);
  };

  const handleExportCSV = () => {
    const csvData = `Дата,Стратегия,PnL,Gas,TxHash\n`;
    const blob = new Blob([csvData], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `trading-report-${Date.now()}.csv`;
    link.click();
    URL.revokeObjectURL(url);

    toast({
      title: "CSV экспортирован",
      description: "Отчёт сохранён на ваш компьютер",
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold mb-2">Вывод профита</h3>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Выведите заработанный профит на ваш MetaMask кошелек
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-2xl text-green-600">
            +${totalProfit.toFixed(2)} USDC
          </CardTitle>
          <CardDescription>Доступный профит для вывода</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <span className="text-gray-500">Всего сделок:</span>
              <p className="font-semibold">{analytics?.totalTrades || 0}</p>
            </div>
            <div>
              <span className="text-gray-500">Успешных:</span>
              <p className="font-semibold text-green-600">{analytics?.successfulTrades || 0}</p>
            </div>
            <div>
              <span className="text-gray-500">Потрачено gas:</span>
              <p className="font-semibold">~${analytics?.totalGasSpent?.toFixed(3) || '0.00'}</p>
            </div>
            <div>
              <span className="text-gray-500">Чистая прибыль:</span>
              <p className="font-semibold text-green-600">+${totalProfit.toFixed(2)}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-3">
        <Button 
          onClick={handleWithdraw}
          disabled={withdrawMutation.isPending || totalProfit === 0}
          className="w-full"
          size="lg"
          data-testid="button-withdraw"
        >
          {withdrawMutation.isPending ? "Выводится..." : "Вывести профит на MetaMask"}
        </Button>
        
        <Button 
          variant="outline"
          onClick={handleExportCSV}
          className="w-full"
          data-testid="button-export-csv"
        >
          Экспорт в CSV
        </Button>
      </div>

      <div className="text-xs text-gray-500 text-center">
        FlashbotVault.withdraw() • Gas ~0.001 MATIC • USDC приходят мгновенно
      </div>
    </div>
  );
}

function LiveAnalytics({ strategyConfig }: { strategyConfig: StrategyConfig }) {
  const { data: analytics, isLoading } = useQuery({
    queryKey: ['/api/office/analytics'],
    queryFn: async () => {
      const response = await fetch('/api/office/analytics?userId=demo-user-1');
      return response.json();
    },
    refetchInterval: 10000,
  });

  if (isLoading) {
    return (
      <Card className="sticky top-6">
        <CardHeader>
          <CardTitle className="text-lg">Live Аналитика</CardTitle>
          <CardDescription>Загрузка...</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card className="sticky top-6">
      <CardHeader>
        <CardTitle className="text-lg">Live Аналитика</CardTitle>
        <CardDescription>Метрики в реальном времени</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <div className="flex justify-between items-center">
            <span className="text-sm text-gray-600 dark:text-gray-400">PnL</span>
            <span className="text-lg font-bold text-green-600" data-testid="text-pnl">
              +${analytics?.totalPnl?.toFixed(2) || '0.00'}
            </span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-sm text-gray-600 dark:text-gray-400">Health Factor</span>
            <span className="text-lg font-bold" data-testid="text-health-factor">
              {analytics?.healthFactor?.toFixed(2) || '1.05'}
            </span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-sm text-gray-600 dark:text-gray-400">Gas</span>
            <span className="text-lg font-bold" data-testid="text-gas">
              ~${analytics?.totalGasSpent?.toFixed(3) || '0.001'}
            </span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-sm text-gray-600 dark:text-gray-400">Цена</span>
            <span className="text-lg font-bold" data-testid="text-current-price">
              ${analytics?.currentPrice?.toFixed(2) || '0.00'}
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
