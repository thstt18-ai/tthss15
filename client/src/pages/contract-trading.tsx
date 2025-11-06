import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Slider } from "@/components/ui/slider";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { 
  Wallet, 
  TrendingUp, 
  Activity, 
  Download, 
  Play, 
  Square,
  CheckCircle2,
  XCircle,
  Filter,
  RefreshCw
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useLocation } from "wouter";

interface ContractLog {
  id: number;
  timestamp: string;
  amount: string;
  route: string;
  pnl: string;
  gasUsed: string;
  txHash?: string;
  status: string;
}

export default function ContractTrading() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [tradeAmount, setTradeAmount] = useState(100);
  const [autoReinvest, setAutoReinvest] = useState(false);
  const [tradingProgress, setTradingProgress] = useState(0);
  const [isTrading, setIsTrading] = useState(false);
  const [selectedRoutes, setSelectedRoutes] = useState<string[]>([]);
  const [filters, setFilters] = useState({
    startDate: '',
    endDate: '',
    route: '',
    status: ''
  });

  // Query contract balance
  const { data: balance } = useQuery({
    queryKey: ['/api/contract/balance'],
    refetchInterval: 10000,
  });

  // Query trading logs
  const { data: logs = [], refetch: refetchLogs } = useQuery<ContractLog[]>({
    queryKey: ['/api/contract/logs', filters],
    queryFn: async () => {
      const params = new URLSearchParams();
      Object.entries(filters).forEach(([key, value]) => {
        if (value) params.append(key, value);
      });
      const res = await apiRequest('GET', `/api/contract/logs?${params}`);
      return await res.json();
    },
    refetchInterval: 5000,
  });

  // Simulate trading
  const startTradeMutation = useMutation({
    mutationFn: async () => {
      // Create initial log
      await apiRequest('POST', '/api/contract/log', {
        amount: tradeAmount.toString(),
        route: selectedRoutes.join(' → '),
        pnl: '0',
        gasUsed: '0',
        status: 'pending'
      });

      setIsTrading(true);
      setTradingProgress(0);

      // Simulate trading progress
      for (let i = 0; i <= 100; i += 10) {
        await new Promise(resolve => setTimeout(resolve, 500));
        setTradingProgress(i);
      }

      // Simulate profit
      const profit = (tradeAmount * 0.02).toFixed(2);
      const gasUsed = (0.5).toFixed(4);

      // Update log with result
      await apiRequest('POST', '/api/contract/log', {
        amount: tradeAmount.toString(),
        route: selectedRoutes.join(' → '),
        pnl: profit,
        gasUsed: gasUsed,
        status: 'success',
        txHash: '0x' + Math.random().toString(16).substring(2, 66)
      });

      return { profit, gasUsed };
    },
    onSuccess: (data) => {
      setIsTrading(false);
      setTradingProgress(0);
      queryClient.invalidateQueries({ queryKey: ['/api/contract/logs'] });
      queryClient.invalidateQueries({ queryKey: ['/api/contract/balance'] });

      toast({
        title: '✅ Торговля завершена',
        description: `Профит: +${data.profit} USDT | Gas: ${data.gasUsed} MATIC`
      });
    },
    onError: (error: any) => {
      setIsTrading(false);
      setTradingProgress(0);
      toast({
        title: '❌ Ошибка торговли',
        description: error.message,
        variant: 'destructive'
      });
    }
  });

  const exportCSV = async () => {
    try {
      const res = await apiRequest('GET', '/api/contract/export/csv');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `contract-logs-${Date.now()}.csv`;
      a.click();
      URL.revokeObjectURL(url);

      toast({ title: '✅ CSV экспортирован' });
    } catch (error: any) {
      toast({
        title: '❌ Ошибка экспорта',
        description: error.message,
        variant: 'destructive'
      });
    }
  };

  const contractBalance = parseFloat(balance?.contractBalance || '0');
  const maxTradeAmount = Math.max(0, contractBalance - 1); // cushion 1 USDT

  return (
    <div className="container mx-auto p-6 space-y-6 max-w-7xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Торговля с контракта</h1>
          <p className="text-muted-foreground">Полный цикл торговли без собственного депозита</p>
        </div>
        <Badge variant={contractBalance > 10 ? "default" : "destructive"} className="text-lg px-4 py-2">
          <Wallet className="h-4 w-4 mr-2" />
          {contractBalance.toFixed(2)} USDT
        </Badge>
      </div>

      <Tabs defaultValue="status" className="space-y-4">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="status">Состояние</TabsTrigger>
          <TabsTrigger value="fund">Пополнение</TabsTrigger>
          <TabsTrigger value="trade">Торговля</TabsTrigger>
          <TabsTrigger value="logs">Логи</TabsTrigger>
        </TabsList>

        {/* Tab 1: Contract Status */}
        <TabsContent value="status" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Состояние контракта</CardTitle>
              <CardDescription>Баланс и статус развёртывания</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="p-4 border rounded-lg">
                  <div className="text-sm text-muted-foreground mb-1">Баланс контракта</div>
                  <div className="text-2xl font-bold text-green-600">
                    {contractBalance.toFixed(2)} USDT
                  </div>
                </div>
                <div className="p-4 border rounded-lg">
                  <div className="text-sm text-muted-foreground mb-1">Статус</div>
                  <Badge variant={balance?.contractAddress ? "default" : "destructive"}>
                    {balance?.contractAddress ? '✅ Контракт развёрнут' : '❌ Контракт не развёрнут'}
                  </Badge>
                </div>
              </div>

              {!balance?.contractAddress && (
                <Button onClick={() => navigate('/settings')} className="w-full">
                  Развернуть контракт
                </Button>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 2: Funding */}
        <TabsContent value="fund" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Пополнение контракта</CardTitle>
              <CardDescription>Отправьте USDT на адрес контракта</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="p-4 border rounded-lg bg-blue-50 dark:bg-blue-950 space-y-2">
                <div className="font-semibold">📋 Инструкция:</div>
                <ol className="list-decimal list-inside space-y-1 text-sm">
                  <li>Разверните контракт в разделе «Настройки»</li>
                  <li>Отправьте минимум 10 USDT на адрес контракта</li>
                  <li>Подождите 30–60 секунд для подтверждения</li>
                </ol>
              </div>

              {balance?.contractAddress && (
                <div className="p-3 bg-muted rounded font-mono text-sm break-all">
                  {balance.contractAddress}
                </div>
              )}

              <Button 
                className="w-full" 
                disabled={!balance?.contractAddress}
                onClick={() => {
                  toast({
                    title: '💳 Откройте MetaMask',
                    description: 'Отправьте 10 USDT на адрес контракта'
                  });
                }}
              >
                Пополнить контракт (10 USDT)
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 3: Trading */}
        <TabsContent value="trade" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Торговля (3-шаговый визард)</CardTitle>
              <CardDescription>Выберите сумму → Торгуйте → Реинвестируйте</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Step 1: Amount Selection */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Шаг 1: Выбор суммы</span>
                  <span className="text-muted-foreground">{tradeAmount} USDT</span>
                </div>

                <Slider
                  value={[tradeAmount]}
                  onValueChange={(value) => setTradeAmount(value[0])}
                  min={1}
                  max={maxTradeAmount > 0 ? maxTradeAmount : 1000}
                  step={10}
                  disabled={isTrading}
                />

                <div className="text-xs text-muted-foreground">
                  Доступно: {maxTradeAmount.toFixed(2)} USDT
                </div>

                <Button 
                  className="w-full" 
                  disabled={isTrading || contractBalance < 10}
                  onClick={() => {
                    setSelectedRoutes(['USDT → WETH → USDC → USDT']);
                    toast({ title: '✅ Найден 1 профитный маршрут' });
                  }}
                >
                  Найти профитные сделки
                </Button>

                {selectedRoutes.length > 0 && (
                  <div className="p-3 border rounded-lg space-y-2">
                    <div className="text-sm font-semibold">Выбранные маршруты:</div>
                    {selectedRoutes.map((route, i) => (
                      <div key={i} className="text-sm text-muted-foreground">
                        {i + 1}. {route}
                      </div>
                    ))}
                    <div className="text-sm font-semibold text-green-600">
                      Ожидаемый профит: +{(tradeAmount * 0.02).toFixed(2)} USDT
                    </div>
                  </div>
                )}
              </div>

              {/* Step 2: Live Trading */}
              {isTrading && (
                <div className="space-y-4 p-4 border rounded-lg bg-blue-50 dark:bg-blue-950">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Шаг 2: Торговля (Live)</span>
                    <Activity className="h-4 w-4 animate-pulse text-blue-600" />
                  </div>

                  <Progress value={tradingProgress} className="h-2" />

                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div>Health Factor: <span className="text-green-600">1.5</span></div>
                    <div>Gas Used: <span className="text-orange-600">0.3 MATIC</span></div>
                    <div>Filled: <span className="text-blue-600">{tradingProgress}%</span></div>
                    <div>Price: <span className="text-purple-600">$1.00</span></div>
                  </div>

                  <div className="flex gap-2">
                    <Button variant="destructive" size="sm" onClick={() => setIsTrading(false)}>
                      <Square className="h-3 w-3 mr-1" />
                      Остановить
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setIsTrading(false)}>
                      Остановить и вывести
                    </Button>
                  </div>
                </div>
              )}

              {/* Step 3: Reinvest */}
              {!isTrading && selectedRoutes.length > 0 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Шаг 3: Реинвест</span>
                  </div>

                  <div className="flex items-center space-x-2">
                    <Checkbox 
                      id="auto-reinvest" 
                      checked={autoReinvest}
                      onCheckedChange={(checked) => setAutoReinvest(checked as boolean)}
                    />
                    <label htmlFor="auto-reinvest" className="text-sm cursor-pointer">
                      Авто-реинвест каждые 30 мин
                    </label>
                  </div>

                  <Button 
                    className="w-full" 
                    onClick={() => startTradeMutation.mutate()}
                    disabled={isTrading || contractBalance < 10}
                  >
                    <Play className="h-4 w-4 mr-2" />
                    Начать новую сессию
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 4: Logs */}
        <TabsContent value="logs" className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Логи торговли</CardTitle>
                  <CardDescription>История всех торговых операций</CardDescription>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => refetchLogs()}>
                    <RefreshCw className="h-3 w-3 mr-1" />
                    Обновить
                  </Button>
                  <Button variant="outline" size="sm" onClick={exportCSV}>
                    <Download className="h-3 w-3 mr-1" />
                    CSV
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Filters */}
              <div className="grid gap-2 md:grid-cols-4">
                <Input
                  type="date"
                  placeholder="От"
                  value={filters.startDate}
                  onChange={(e) => setFilters({...filters, startDate: e.target.value})}
                />
                <Input
                  type="date"
                  placeholder="До"
                  value={filters.endDate}
                  onChange={(e) => setFilters({...filters, endDate: e.target.value})}
                />
                <Input
                  placeholder="Маршрут"
                  value={filters.route}
                  onChange={(e) => setFilters({...filters, route: e.target.value})}
                />
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm"
                  value={filters.status}
                  onChange={(e) => setFilters({...filters, status: e.target.value})}
                >
                  <option value="">Все статусы</option>
                  <option value="success">Успешно</option>
                  <option value="pending">В процессе</option>
                  <option value="failed">Ошибка</option>
                </select>
              </div>

              {/* Logs Table */}
              <div className="border rounded-lg">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Дата</TableHead>
                      <TableHead>Время</TableHead>
                      <TableHead>Сумма</TableHead>
                      <TableHead>Маршрут</TableHead>
                      <TableHead>PnL</TableHead>
                      <TableHead>Gas</TableHead>
                      <TableHead>Tx Hash</TableHead>
                      <TableHead>Статус</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {logs.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center text-muted-foreground">
                          Нет логов
                        </TableCell>
                      </TableRow>
                    ) : (
                      logs.map((log) => {
                        const date = new Date(log.timestamp);
                        return (
                          <TableRow key={log.id}>
                            <TableCell>{date.toLocaleDateString('ru-RU')}</TableCell>
                            <TableCell>{date.toLocaleTimeString('ru-RU')}</TableCell>
                            <TableCell>{log.amount} USDT</TableCell>
                            <TableCell className="max-w-[200px] truncate">{log.route}</TableCell>
                            <TableCell className={cn(
                              'font-semibold',
                              parseFloat(log.pnl) > 0 ? 'text-green-600' : 'text-red-600'
                            )}>
                              {parseFloat(log.pnl) > 0 ? '+' : ''}{log.pnl} USDT
                            </TableCell>
                            <TableCell>{log.gasUsed} MATIC</TableCell>
                            <TableCell className="font-mono text-xs">
                              {log.txHash ? (
                                <a 
                                  href={`https://polygonscan.com/tx/${log.txHash}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-blue-600 hover:underline"
                                >
                                  {log.txHash.substring(0, 10)}...
                                </a>
                              ) : '-'}
                            </TableCell>
                            <TableCell>
                              {log.status === 'success' && <CheckCircle2 className="h-4 w-4 text-green-600" />}
                              {log.status === 'failed' && <XCircle className="h-4 w-4 text-red-600" />}
                              {log.status === 'pending' && <Activity className="h-4 w-4 text-blue-600 animate-spin" />}
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}