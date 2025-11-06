import { Switch, Route, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { ThemeProvider } from "@/components/theme-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import Dashboard from "@/pages/dashboard";
import Settings from "@/pages/settings";
import Ledger from "@/pages/ledger";
import Safe from "@/pages/safe";
import Wallet from "@/pages/wallet";
import Trade from "@/pages/trade";
import TransactionsPage from "@/pages/transactions";
import DocumentationPage from "@/pages/documentation";
import LogsPage from "@/pages/logs";
import RiskManagement from "@/pages/risk-management";
import AIAssistant from "@/pages/ai-assistant";
import NotFoundPage from "@/pages/not-found";
import { Suspense, lazy, useEffect } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import FullTradeFlow from "./pages/full-trade-flow";
import AdvancedTrading from "@/pages/advanced-trading";
import AutoSignPage from "@/pages/auto-sign";
import MetaMaskOfficePage from "@/pages/metamask-office";
import SocialPage from "./pages/social";
import ContractTrading from "@/pages/contract-trading";
import LoginPage from "@/pages/login";
import UsersPage from "@/pages/users";
import AccountPage from "@/pages/account";

const ContractPreCheck = lazy(() => import('./pages/contract-pre-check'));

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const [, setLocation] = useLocation();
  
  const { data: user, isLoading, error } = useQuery({
    queryKey: ["/api/auth/me"],
    retry: false,
  });

  useEffect(() => {
    if (!isLoading && (error || !user)) {
      setLocation("/login");
    }
  }, [isLoading, error, user, setLocation]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <Skeleton className="h-12 w-64" />
      </div>
    );
  }

  if (error || !user) {
    return null;
  }

  return <>{children}</>;
}

export default function App() {
  const [location] = useLocation();
  const isLoginPage = location === "/login";
  
  const sidebarStyle = {
    "--sidebar-width": "20rem",
    "--sidebar-width-icon": "4rem",
  };

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider defaultTheme="dark" storageKey="app-theme">
        <TooltipProvider>
          <SidebarProvider style={sidebarStyle as React.CSSProperties}>
            <div className="flex h-screen w-full">
              {!isLoginPage && <AppSidebar />}
              <div className="flex flex-col flex-1 overflow-hidden">
                {!isLoginPage && (
                  <header className="flex items-center justify-between p-2 border-b gap-2">
                    <SidebarTrigger data-testid="button-sidebar-toggle" />
                    <ThemeToggle />
                  </header>
                )}
                <main className="flex-1 overflow-auto">
                  <Switch>
                    <Route path="/login">
                      {() => <LoginPage />}
                    </Route>
                    <Route path="/">
                      {() => (
                        <ProtectedRoute>
                          <Dashboard />
                        </ProtectedRoute>
                      )}
                    </Route>
                    <Route path="/settings">
                      {() => <ProtectedRoute><Settings /></ProtectedRoute>}
                    </Route>
                    <Route path="/risk-management">
                      {() => <ProtectedRoute><RiskManagement /></ProtectedRoute>}
                    </Route>
                    <Route path="/ledger">
                      {() => <ProtectedRoute><Ledger /></ProtectedRoute>}
                    </Route>
                    <Route path="/safe">
                      {() => <ProtectedRoute><Safe /></ProtectedRoute>}
                    </Route>
                    <Route path="/wallet">
                      {() => <ProtectedRoute><Wallet /></ProtectedRoute>}
                    </Route>
                    <Route path="/trade">
                      {() => <ProtectedRoute><Trade /></ProtectedRoute>}
                    </Route>
                    <Route path="/transactions">
                      {() => <ProtectedRoute><TransactionsPage /></ProtectedRoute>}
                    </Route>
                    <Route path="/documentation">
                      {() => <ProtectedRoute><DocumentationPage /></ProtectedRoute>}
                    </Route>
                    <Route path="/logs">
                      {() => <ProtectedRoute><LogsPage /></ProtectedRoute>}
                    </Route>
                    <Route path="/full-trade">
                      {() => <ProtectedRoute><FullTradeFlow /></ProtectedRoute>}
                    </Route>
                    <Route path="/advanced-trading">
                      {() => <ProtectedRoute><AdvancedTrading /></ProtectedRoute>}
                    </Route>
                    <Route path="/auto-sign">
                      {() => <ProtectedRoute><AutoSignPage /></ProtectedRoute>}
                    </Route>
                    <Route path="/metamask-office">
                      {() => <ProtectedRoute><MetaMaskOfficePage /></ProtectedRoute>}
                    </Route>
                    <Route path="/contract-trading">
                      {() => <ProtectedRoute><ContractTrading /></ProtectedRoute>}
                    </Route>
                    <Route path="/contract-pre-check">
                      {() => (
                        <ProtectedRoute>
                          <Suspense fallback={<div className="p-6">Загрузка...</div>}>
                            <ContractPreCheck />
                          </Suspense>
                        </ProtectedRoute>
                      )}
                    </Route>
                    <Route path="/social">
                      {() => <ProtectedRoute><SocialPage /></ProtectedRoute>}
                    </Route>
                    <Route path="/users">
                      {() => <ProtectedRoute><UsersPage /></ProtectedRoute>}
                    </Route>
                    <Route path="/account">
                      {() => <ProtectedRoute><AccountPage /></ProtectedRoute>}
                    </Route>
                    <Route path="/ai-assistant">
                      {() => (
                        <ProtectedRoute>
                          <Suspense fallback={
                            <div className="container mx-auto p-6 space-y-6">
                              <Skeleton className="h-12 w-64" />
                              <Skeleton className="h-[600px]" />
                            </div>
                          }>
                            <AIAssistant />
                          </Suspense>
                        </ProtectedRoute>
                      )}
                    </Route>
                    <Route>
                      {() => <NotFoundPage />}
                    </Route>
                  </Switch>
                </main>
              </div>
            </div>
          </SidebarProvider>
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}