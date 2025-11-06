import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Activity, AlertTriangle, CheckCircle2, Wifi, WifiOff, Fuel, Wallet, FileCode, RefreshCw, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";

interface HealthMetrics {
  rpcStatus: 'healthy' | 'degraded' | 'down';
  gasPrice: number;
  blockNumber: number;
  walletBalance: string;
  approvalStatus: { [token: string]: boolean };
  contractStatus: 'deployed' | 'not_found' | 'error';
  lastTradeAge: number;
  errorRate: number;
  profitability: number;
  active_dex_count: number;
}

interface RpcStatus {
  isFullyOperational: boolean;
  healthyEndpoints: number;
  totalEndpoints: number;
  connections: {
    url: string;
    chainId: number;
    blockNumber: number;
    isHealthy: boolean;
    latency: number;
    errorCount: number;
  }[];
}

export function TradingHealthDashboard() {
  const { toast } = useToast();

  const { data: metrics, isLoading } = useQuery<HealthMetrics>({
    queryKey: ["/api/health/metrics"],
    refetchInterval: 10000,
  });

  const { data: rpcStatus } = useQuery<RpcStatus>({
    queryKey: ['/api/rpc/status'],
    refetchInterval: 30000, // Обновление каждые 30 секунд
  });

  const refreshMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('POST', '/api/health/refresh-all');
      return await res.json();
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['/api/health/metrics'] });
      queryClient.invalidateQueries({ queryKey: ['/api/contract/balance'] });
      queryClient.invalidateQueries({ queryKey: ['/api/wallet/balance'] });
      queryClient.invalidateQueries({ queryKey: ['/api/rpc/status'] }); // Invalidate RPC status query as well

      if (data.success) {
        toast({
          title: '✅ Обновление завершено',
          description: data.message || 'Все метрики системы успешно обновлены',
        });
      } else if (data.partial) {
        toast({
          title: '⚠️ Частичное обновление',
          description: data.message || 'Некоторые метрики обновлены с ошибками',
          variant: 'default',
        });
      } else {
        toast({
          title: '❌ Обновление не удалось',
          description: data.message || 'Не удалось обновить метрики',
          variant: 'destructive',
        });
      }
    },
    onError: (error: any) => {
      toast({
        title: '❌ Ошибка обновления',
        description: error.message,
        variant: 'destructive',
      });
    },
  });

  if (isLoading || !metrics) {
    return null;
  }

  const overallHealth =
    metrics.rpcStatus === 'healthy' &&
    metrics.errorRate < 5 &&
    metrics.profitability > 40;

  return (
    <>
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-5 w-5" />
            Здоровье системы
          </CardTitle>
          <div className="flex items-center gap-2">
            <Badge variant={overallHealth ? "default" : "destructive"}>
              {overallHealth ? "Отлично" : "Требует внимания"}
            </Badge>
            <Button
              variant="outline"
              size="sm"
              onClick={() => refreshMutation.mutate()}
              disabled={refreshMutation.isPending}
              data-testid="button-refresh-all"
            >
              <RefreshCw className={cn("h-4 w-4 mr-2", refreshMutation.isPending && "animate-spin")} />
              {refreshMutation.isPending ? 'Обновление...' : 'Обновить всё'}
            </Button>
          </div>
        </div>
        <CardDescription>Мониторинг критических компонентов торговли</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* RPC Status */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {metrics.rpcStatus === 'healthy' ? (
              <Wifi className="h-4 w-4 text-green-500" />
            ) : (
              <WifiOff className="h-4 w-4 text-red-500" />
            )}
            <span className="text-sm font-medium">RPC Подключение</span>
          </div>
          <Badge variant={metrics.rpcStatus === 'healthy' ? 'default' : 'destructive'}>
            {metrics.rpcStatus === 'healthy' ? 'Активно' : 'Недоступно'}
          </Badge>
        </div>

        {/* Gas Price */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Fuel className="h-4 w-4 text-blue-500" />
              <span className="text-sm font-medium">Цена газа</span>
            </div>
            <span className="text-sm text-muted-foreground">{metrics.gasPrice.toFixed(1)} Gwei</span>
          </div>
          <Progress
            value={Math.min((metrics.gasPrice / 200) * 100, 100)}
            className={cn(
              metrics.gasPrice > 150 && "bg-red-200",
              metrics.gasPrice <= 150 && "bg-green-200"
            )}
          />
        </div>

        {/* Wallet Balance */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wallet className="h-4 w-4 text-purple-500" />
            <span className="text-sm font-medium">Баланс кошелька</span>
          </div>
          <span className={cn(
            "text-sm font-mono",
            parseFloat(metrics.walletBalance) < 0.1 && "text-red-500",
            parseFloat(metrics.walletBalance) >= 0.1 && "text-green-500"
          )}>
            {parseFloat(metrics.walletBalance).toFixed(4)} MATIC
          </span>
        </div>

        {/* Error Rate */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-yellow-500" />
              <span className="text-sm font-medium">Частота ошибок</span>
            </div>
            <span className="text-sm text-muted-foreground">{metrics.errorRate}/мин</span>
          </div>
          <Progress
            value={Math.min((metrics.errorRate / 20) * 100, 100)}
            className={cn(
              metrics.errorRate > 10 && "bg-red-200",
              metrics.errorRate <= 10 && "bg-green-200"
            )}
          />
        </div>

        {/* Profitability */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-green-500" />
              <span className="text-sm font-medium">Прибыльность</span>
            </div>
            <span className="text-sm text-muted-foreground">{metrics.profitability.toFixed(1)}%</span>
          </div>
          <Progress
            value={metrics.profitability}
            className="bg-green-200"
          />
        </div>

        {/* Contract Status */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileCode className="h-4 w-4 text-indigo-500" />
            <span className="text-sm font-medium">Смарт-контракт</span>
          </div>
          <Badge variant={metrics.contractStatus === 'deployed' ? 'default' : 'secondary'}>
            {metrics.contractStatus === 'deployed' ? 'Развернут' : 'Не найден'}
          </Badge>
        </div>
      </CardContent>
    </Card>

{/* RPC Connections Details */}
{rpcStatus?.connections && rpcStatus.connections.length > 0 && (
  <Card>
    <CardHeader>
      <CardTitle>RPC Подключения</CardTitle>
      <CardDescription>Статус всех RPC endpoints</CardDescription>
    </CardHeader>
    <CardContent>
      <div className="space-y-2">
        {rpcStatus.connections.map((conn: any, idx: number) => (
          <div key={idx} className="flex items-center justify-between p-3 border rounded-lg">
            <div className="flex items-center gap-3">
              {conn.isHealthy ? (
                <CheckCircle2 className="h-4 w-4 text-green-500" />
              ) : (
                <XCircle className="h-4 w-4 text-red-500" />
              )}
              <div>
                <p className="text-sm font-medium">{conn.url}</p>
                <p className="text-xs text-muted-foreground">
                  Chain {conn.chainId} • Block #{conn.blockNumber}
                </p>
              </div>
            </div>
            <div className="text-right">
              <Badge variant={conn.isHealthy ? "default" : "destructive"}>
                {conn.isHealthy ? 'Подключен' : 'Ошибка'}
              </Badge>
              {conn.isHealthy && (
                <p className="text-xs text-muted-foreground mt-1">
                  {conn.latency}ms
                </p>
              )}
              {!conn.isHealthy && conn.errorCount > 0 && (
                <p className="text-xs text-destructive mt-1">
                  Ошибок: {conn.errorCount}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
    </CardContent>
  </Card>
)}

{/* Alerts Section */}
{metrics && (
  <Card>
    <CardHeader>
      <CardTitle>Статус Системы</CardTitle>
      <CardDescription>Автоматический мониторинг и оповещения</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
    </CardContent>
  </Card>
)}
    </>
  );
}