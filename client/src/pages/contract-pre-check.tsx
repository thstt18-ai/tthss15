import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { CheckCircle2, XCircle, AlertTriangle, TrendingUp, FileSignature } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

interface PreCheckResult {
  success: boolean;
  isSigned: boolean;
  balance: number;
  healthFactor: number;
  maxFlash: number;
  minProfit: number;
  gasPrice: number;
  gasWarning: boolean;
  contractAddress: string;
  error?: string;
  message?: string;
}

interface CheckItemProps {
  label: string;
  value: string;
  status: 'success' | 'error';
}

const CheckItem = ({ label, value, status }: CheckItemProps) => {
  const Icon = status === 'success' ? CheckCircle2 : XCircle;
  const iconColor = status === 'success' ? 'text-green-600' : 'text-red-600';

  return (
    <div className="flex items-center justify-between p-3 border rounded-lg">
      <div className="flex items-center gap-3">
        <Icon className={`h-5 w-5 ${iconColor}`} />
        <span className="font-medium">{label}</span>
      </div>
      <span className="text-muted-foreground">{value}</span>
    </div>
  );
};

export default function ContractPreCheckPage() {
  const [checks, setChecks] = useState<PreCheckResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [signing, setSigning] = useState(false);
  const [showSignDialog, setShowSignDialog] = useState(false);

  const { data, isLoading, error } = useQuery<PreCheckResult>({
    queryKey: ['/api/contract/pre-check'],
    refetchInterval: 10000,
    onSuccess: (data) => {
      setChecks(data);
    }
  });

  if (isLoading) {
    return (
      <div className="container mx-auto p-6">
        <Card>
          <CardContent className="py-8 text-center">
            <p className="text-muted-foreground">Проверка контракта...</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (error || !data?.success) {
    return (
      <div className="container mx-auto p-6">
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            {data?.message || (error as Error)?.message || 'Ошибка проверки контракта'}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const predefinedChecks = [
    {
      label: 'Баланс контракта (USDT)',
      value: `${data.balance.toFixed(2)} USDT`,
      status: data.balance >= 10,
      icon: data.balance >= 10 ? CheckCircle2 : XCircle
    },
    {
      label: 'Health Factor',
      value: data.healthFactor.toFixed(2),
      status: data.healthFactor >= 1.05,
      icon: data.healthFactor >= 1.05 ? CheckCircle2 : XCircle
    },
    {
      label: 'Max Flash Amount',
      value: `${data.maxFlash.toFixed(0)} USDT`,
      status: data.maxFlash >= 100,
      icon: data.maxFlash >= 100 ? CheckCircle2 : XCircle
    },
    {
      label: 'Gas Price',
      value: `${data.gasPrice.toFixed(2)} Gwei`,
      status: !data.gasWarning,
      icon: !data.gasWarning ? CheckCircle2 : AlertTriangle
    },
  ];

  const allPassed = predefinedChecks.every(c => c.status) && data.isSigned;

  return (
    <div className="container mx-auto p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Пред-торговая проверка</h1>
          <p className="text-muted-foreground">Состояние контракта перед началом торговли</p>
        </div>
        <Badge variant={allPassed ? "default" : "destructive"} className="text-lg px-4 py-2">
          {allPassed ? '✅ Готов к торговле' : '❌ Не готов'}
        </Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Результаты проверки</CardTitle>
          <CardDescription>
            Адрес контракта: <span className="font-mono">{data.contractAddress}</span>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {predefinedChecks.map((check, idx) => {
            const Icon = check.icon;
            return (
              <div key={idx} className="flex items-center justify-between p-3 border rounded-lg">
                <div className="flex items-center gap-3">
                  <Icon className={`h-5 w-5 ${check.status ? 'text-green-600' : 'text-red-600'}`} />
                  <span className="font-medium">{check.label}</span>
                </div>
                <span className="text-muted-foreground">{check.value}</span>
              </div>
            );
          })}

          <CheckItem
            label="✍️ Контракт подписан"
            value={data.isSigned ? '✅ Подписан (можно торговать)' : '❌ Не подписан'}
            status={data.isSigned ? 'success' : 'error'}
          />

          {!data.isSigned && (
            <Button
              onClick={() => setShowSignDialog(true)}
              className="w-full"
              variant="default"
            >
              <FileSignature className="mr-2 h-4 w-4" />
              Подписать контракт (0 газа, EIP-712)
            </Button>
          )}
        </CardContent>
      </Card>

      {!allPassed && (
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            <div className="space-y-2">
              <p className="font-medium">Рекомендации:</p>
              <ul className="list-disc list-inside space-y-1 text-sm">
                {data.balance < 10 && <li>Пополните контракт минимум 10 USDT</li>}
                {data.healthFactor < 1.05 && <li>Health Factor низкий - проверьте ликвидность</li>}
                {data.gasWarning && <li>Gas Price высокий (&gt;50 Gwei) - рекомендуется подождать</li>}
                {!data.isSigned && <li>Подпишите контракт через MetaMask (0 газа)</li>}
              </ul>
            </div>
          </AlertDescription>
        </Alert>
      )}

      <Dialog open={showSignDialog} onOpenChange={setShowSignDialog}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Подписание контракта (0 газа)</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <Alert>
              <AlertDescription>
                ✨ EIP-712 подпись не требует газа. MetaMask покажет окно "Sign" вместо "Confirm".
              </AlertDescription>
            </Alert>
            <p className="text-sm text-muted-foreground">
              Подпись действительна 5 минут и подтверждает ваше согласие на использование контракта.
            </p>
            <Button 
              onClick={async () => {
                setSigning(true);
                try {
                  if (!window.ethereum) throw new Error('MetaMask не установлен');
                  
                  const provider = new ethers.BrowserProvider(window.ethereum);
                  const signer = await provider.getSigner();
                  const address = await signer.getAddress();
                  
                  // Получаем nonce с контракта
                  const contract = new ethers.Contract(
                    data.contractAddress,
                    ['function nonces(address) view returns (uint256)'],
                    provider
                  );
                  const nonce = await contract.nonces(address);
                  
                  // EIP-712 Domain
                  const domain = {
                    name: 'ArbitrageExecutor',
                    version: '1',
                    chainId: 137, // Polygon Mainnet
                    verifyingContract: data.contractAddress
                  };
                  
                  // EIP-712 Types
                  const types = {
                    Sign: [
                      { name: 'owner', type: 'address' },
                      { name: 'nonce', type: 'uint256' },
                      { name: 'deadline', type: 'uint256' }
                    ]
                  };
                  
                  // Value
                  const deadline = Math.floor(Date.now() / 1000) + 300; // 5 минут
                  const value = {
                    owner: address,
                    nonce: nonce.toString(),
                    deadline
                  };
                  
                  // Подпись через MetaMask (0 газа!)
                  const signature = await signer.signTypedData(domain, types, value);
                  const sig = ethers.Signature.from(signature);
                  
                  // Отправляем на backend для верификации
                  const response = await fetch('/api/contract/verify-signature', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      owner: address,
                      deadline,
                      v: sig.v,
                      r: sig.r,
                      s: sig.s
                    })
                  });
                  
                  if (!response.ok) throw new Error('Ошибка верификации подписи');
                  
                  setShowSignDialog(false);
                  // Перезагрузить данные
                  window.location.reload();
                } catch (error: any) {
                  console.error('Ошибка подписи:', error);
                  alert(error.message);
                } finally {
                  setSigning(false);
                }
              }} 
              disabled={signing}
            >
              {signing ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Подписываем...
                </>
              ) : (
                <>
                  <FileSignature className="mr-2 h-4 w-4" />
                  Подписать с помощью MetaMask (0 газа)
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}