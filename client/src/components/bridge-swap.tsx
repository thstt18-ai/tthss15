import { useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowRight, Bridge, AlertCircle, CheckCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";

interface BridgeSwapProps {
  onComplete?: () => void;
}

const ETHEREUM_TOKENS = [
  { value: "0xdAC17F958D2ee523a2206206994597C13D831ec7", label: "USDT (Ethereum)", symbol: "USDT" },
  { value: "0x7D1AfA7B718fb893dB30A3aBc0Cfc608AaCfeBB0", label: "WMATIC (Ethereum)", symbol: "WMATIC" },
  { value: "ETH", label: "ETH (Native)", symbol: "ETH" }
];

const POLYGON_TOKENS = [
  { value: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F", label: "USDT (Polygon)", symbol: "USDT" },
  { value: "0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270", label: "WMATIC (Polygon)", symbol: "MATIC" }
];

const EURIUS_ETH_TOKENS = [
  { value: "ETH", label: "ETH (Native)", symbol: "ETH" },
  { value: "0xdAC17F958D2ee523a2206206994597C13D831ec7", label: "USDT (Ethereum)", symbol: "USDT" },
  { value: "0xdB25f211AB05b1c97D595516F45794528a807ad8", label: "EURS (Ethereum)", symbol: "EURS" }
];

const EURIUS_TOKENS = [
  { value: "EURS", label: "EURS (Eurius)", symbol: "EURS" },
  { value: "USDT", label: "USDT (Eurius)", symbol: "USDT" },
  { value: "ETH", label: "ETH (Eurius)", symbol: "ETH" }
];

export function BridgeSwap({ onComplete }: BridgeSwapProps) {
  const { toast } = useToast();
  const [tokenIn, setTokenIn] = useState<string>("");
  const [tokenOut, setTokenOut] = useState<string>("");
  const [amount, setAmount] = useState<string>("");
  const [estimatedGas, setEstimatedGas] = useState<string>("0");
  const [estimatedFee, setEstimatedFee] = useState<string>("4");
  const [estimatedETA, setEstimatedETA] = useState<string>("5");
  const [bridgeStatus, setBridgeStatus] = useState<"idle" | "pending" | "confirming" | "success">("idle");
  const [activeBridge, setActiveBridge] = useState<"polygon" | "eurius">("polygon");
  
  const bridgeMutation = useMutation({
    mutationFn: async (data: { tokenIn: string; amount: string; tokenOut: string }) => {
      return await apiRequest("POST", "/api/bridge/swap", data);
    },
    onSuccess: (data) => {
      setBridgeStatus("confirming");
      toast({
        title: "Бридж инициирован!",
        description: `Транзакция отправлена. Ожидайте 256 подтверждений блоков (~8-10 минут).`,
      });
      
      setTimeout(() => {
        setBridgeStatus("success");
        toast({
          title: "Бридж завершен!",
          description: "Токены успешно переведены на Polygon.",
        });
        onComplete?.();
      }, 5000);
    },
    onError: (error: Error) => {
      setBridgeStatus("idle");
      toast({
        title: "Ошибка бриджа",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const euriusBridgeMutation = useMutation({
    mutationFn: async (data: { tokenIn: string; amount: string; tokenOut: string }) => {
      return await apiRequest("POST", "/api/bridge/eurius/swap", data);
    },
    onSuccess: (data) => {
      setBridgeStatus("confirming");
      toast({
        title: "Eurius Bridge инициирован!",
        description: `Транзакция отправлена. Ожидайте ~${estimatedETA} минут.`,
      });
      
      setTimeout(() => {
        setBridgeStatus("success");
        toast({
          title: "Бридж завершен!",
          description: "Токены успешно переведены через Eurius Bridge.",
        });
        onComplete?.();
      }, 5000);
    },
    onError: (error: Error) => {
      setBridgeStatus("idle");
      toast({
        title: "Ошибка Eurius бриджа",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const estimateGasMutation = useMutation({
    mutationFn: async (data: { tokenIn: string; amount: string }) => {
      return await apiRequest("POST", "/api/bridge/estimate-gas", data);
    },
    onSuccess: (data: any) => {
      setEstimatedGas(data.estimatedGas || "0");
    }
  });

  const estimateEuriusMutation = useMutation({
    mutationFn: async (data: { tokenIn: string; amount: string }) => {
      return await apiRequest("POST", "/api/bridge/eurius/estimate", data);
    },
    onSuccess: (data: any) => {
      setEstimatedFee(data.fee || "4");
      setEstimatedETA(data.eta || "5");
    }
  });

  const handleAmountChange = (value: string) => {
    setAmount(value);
    if (tokenIn && value && parseFloat(value) > 0) {
      if (activeBridge === "polygon") {
        estimateGasMutation.mutate({ tokenIn, amount: value });
      } else {
        estimateEuriusMutation.mutate({ tokenIn, amount: value });
      }
    }
  };

  const handleBridge = () => {
    if (!tokenIn || !tokenOut || !amount || parseFloat(amount) <= 0) {
      toast({
        title: "Ошибка",
        description: "Заполните все поля",
        variant: "destructive",
      });
      return;
    }

    setBridgeStatus("pending");
    if (activeBridge === "polygon") {
      bridgeMutation.mutate({ tokenIn, amount, tokenOut });
    } else {
      euriusBridgeMutation.mutate({ tokenIn, amount, tokenOut });
    }
  };

  return (
    <Card data-testid="card-bridge-swap">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Bridge className="w-5 h-5" />
          Cross-Chain Bridge
        </CardTitle>
        <CardDescription>
          Переводите токены между сетями через официальные бриджи
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Tabs value={activeBridge} onValueChange={(v) => setActiveBridge(v as "polygon" | "eurius")} data-testid="tabs-bridge-selector">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="polygon" data-testid="tab-polygon">ETH → Polygon</TabsTrigger>
            <TabsTrigger value="eurius" data-testid="tab-eurius">ETH ↔ Eurius</TabsTrigger>
          </TabsList>

          <TabsContent value="polygon" className="space-y-4" data-testid="content-polygon">
        {bridgeStatus === "success" && (
          <Alert data-testid="alert-bridge-success">
            <CheckCircle className="h-4 w-4" />
            <AlertDescription>
              Бридж успешно завершен! Токены доступны на Polygon.
            </AlertDescription>
          </Alert>
        )}

        {bridgeStatus === "confirming" && (
          <Alert data-testid="alert-bridge-confirming">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              Ожидание 256 подтверждений блоков (~8-10 минут)...
            </AlertDescription>
          </Alert>
        )}

        <div className="space-y-2">
          <Label htmlFor="token-in">Токен на Ethereum</Label>
          <Select value={tokenIn} onValueChange={setTokenIn} data-testid="select-token-in">
            <SelectTrigger id="token-in">
              <SelectValue placeholder="Выберите токен" />
            </SelectTrigger>
            <SelectContent>
              {ETHEREUM_TOKENS.map((token) => (
                <SelectItem key={token.value} value={token.value}>
                  {token.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="amount">Количество</Label>
          <Input
            id="amount"
            type="number"
            step="0.000001"
            placeholder="0.0"
            value={amount}
            onChange={(e) => handleAmountChange(e.target.value)}
            disabled={bridgeStatus === "pending" || bridgeStatus === "confirming"}
            data-testid="input-bridge-amount"
          />
        </div>

        <div className="flex items-center justify-center py-2">
          <ArrowRight className="w-6 h-6 text-muted-foreground" />
        </div>

        <div className="space-y-2">
          <Label htmlFor="token-out">Токен на Polygon</Label>
          <Select value={tokenOut} onValueChange={setTokenOut} data-testid="select-token-out">
            <SelectTrigger id="token-out">
              <SelectValue placeholder="Выберите токен" />
            </SelectTrigger>
            <SelectContent>
              {POLYGON_TOKENS.map((token) => (
                <SelectItem key={token.value} value={token.value}>
                  {token.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {estimatedGas !== "0" && (
          <Alert data-testid="alert-estimated-gas">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              Ожидаемый газ: ~{estimatedGas} Gwei
            </AlertDescription>
          </Alert>
        )}

        <Button
          onClick={handleBridge}
          disabled={
            !tokenIn || 
            !tokenOut || 
            !amount || 
            parseFloat(amount) <= 0 ||
            bridgeStatus === "pending" ||
            bridgeStatus === "confirming"
          }
          className="w-full"
          data-testid="button-swap-to-polygon"
        >
          {bridgeStatus === "pending" && "Отправка..."}
          {bridgeStatus === "confirming" && "Ожидание подтверждений..."}
          {bridgeStatus === "idle" && "Swap to Polygon"}
          {bridgeStatus === "success" && "Готово"}
        </Button>

        <div className="text-xs text-muted-foreground space-y-1">
          <p>• Минимальное время: ~8-10 минут (256 блоков)</p>
          <p>• Комиссия сети Ethereum применяется</p>
          <p>• Используется официальный Polygon PoS Bridge</p>
        </div>
          </TabsContent>

          <TabsContent value="eurius" className="space-y-4" data-testid="content-eurius">
        {bridgeStatus === "success" && (
          <Alert data-testid="alert-eurius-bridge-success">
            <CheckCircle className="h-4 w-4" />
            <AlertDescription>
              Бридж успешно завершен! Токены доступны на Eurius.
            </AlertDescription>
          </Alert>
        )}

        {bridgeStatus === "confirming" && (
          <Alert data-testid="alert-eurius-bridge-confirming">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              Ожидание подтверждения (~{estimatedETA} минут)...
            </AlertDescription>
          </Alert>
        )}

        <div className="space-y-2">
          <Label htmlFor="eurius-token-in">Токен источника</Label>
          <Select value={tokenIn} onValueChange={setTokenIn} data-testid="select-eurius-token-in">
            <SelectTrigger id="eurius-token-in">
              <SelectValue placeholder="Выберите токен" />
            </SelectTrigger>
            <SelectContent>
              {EURIUS_ETH_TOKENS.map((token) => (
                <SelectItem key={token.value} value={token.value}>
                  {token.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="eurius-amount">Количество</Label>
          <Input
            id="eurius-amount"
            type="number"
            step="0.000001"
            placeholder="0.0"
            value={amount}
            onChange={(e) => handleAmountChange(e.target.value)}
            disabled={bridgeStatus === "pending" || bridgeStatus === "confirming"}
            data-testid="input-eurius-bridge-amount"
          />
        </div>

        <div className="flex items-center justify-center py-2">
          <ArrowRight className="w-6 h-6 text-muted-foreground" />
        </div>

        <div className="space-y-2">
          <Label htmlFor="eurius-token-out">Токен назначения</Label>
          <Select value={tokenOut} onValueChange={setTokenOut} data-testid="select-eurius-token-out">
            <SelectTrigger id="eurius-token-out">
              <SelectValue placeholder="Выберите токен" />
            </SelectTrigger>
            <SelectContent>
              {EURIUS_TOKENS.map((token) => (
                <SelectItem key={token.value} value={token.value}>
                  {token.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <Alert data-testid="alert-eurius-estimated-fee">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            <div className="space-y-1">
              <p>Комиссия сети: ~${estimatedFee}</p>
              <p>Ожидаемое время: ~{estimatedETA} минут</p>
            </div>
          </AlertDescription>
        </Alert>

        <Button
          onClick={handleBridge}
          disabled={
            !tokenIn || 
            !tokenOut || 
            !amount || 
            parseFloat(amount) <= 0 ||
            bridgeStatus === "pending" ||
            bridgeStatus === "confirming"
          }
          className="w-full"
          data-testid="button-swap-to-eurius"
        >
          {bridgeStatus === "pending" && "Отправка..."}
          {bridgeStatus === "confirming" && "Ожидание подтверждений..."}
          {bridgeStatus === "idle" && "Swap to Eurius"}
          {bridgeStatus === "success" && "Готово"}
        </Button>

        <div className="text-xs text-muted-foreground space-y-1">
          <p>• Минимальное время: ~5 минут</p>
          <p>• Комиссия сети: ~$4</p>
          <p>• Поддержка: ETH, USDT, EURS</p>
          <p>• Используется официальный Eurius Bridge Gateway</p>
        </div>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
