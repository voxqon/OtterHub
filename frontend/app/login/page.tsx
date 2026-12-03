"use client";

import { t, useLocale } from "@/lib/i18n";
import { Suspense, useState } from "react";
import { login } from "@/lib/api";
import { useRouter, useSearchParams } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Lock, Loader2, Eye, EyeOff, ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { useForm } from "react-hook-form";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from "@/components/ui/form";
import { Footer } from "@/components/footer";
import { APP_NAME, APP_TAGLINE } from "@/lib/ui-text";
import { getSafeRedirectPath } from "@/lib/utils/common";
import { LanguageSelect } from "@/components/LanguageSelect";
import { ThemeToggle } from "@/components/ThemeToggle";
import { OtterLogo } from "@/components/OtterLogo";

type LoginFormValues = {
  password: string;
};

function LoginContent() {
  useLocale();
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();

  const form = useForm<LoginFormValues>({
    defaultValues: {
      password: "",
    },
  });

  const onSubmit = async (values: LoginFormValues) => {
    if (loading) return;
    setLoading(true);
    try {
      const success = await login(values.password);
      if (!success) {
        throw new Error(t("登录失败，请检查密码"));
      }
      toast.success(t("登录成功"));
      const redirectUrl = getSafeRedirectPath(
        searchParams.get("redirect"),
        window.location.origin
      );
      router.push(redirectUrl);
    } catch (err: any) {
      console.error("Login failed:", err);
      toast.error(err.message || t("登录失败，请检查密码"));
    } finally {
      setLoading(false);
    }
  };
  const submitLogin = form.handleSubmit(onSubmit);

  return (
    <div className="flex-1 flex flex-col items-center justify-center w-full max-w-[400px] z-10 animate-in fade-in zoom-in-95 duration-500">
      <div className="w-full p-7 sm:p-8 rounded-3xl bg-card border border-border shadow-2xl shadow-black/10 flex flex-col items-center">
        <div className="flex flex-col items-center text-center mb-7">
          <OtterLogo
            size="lg"
            className="mb-4 shadow-lg shadow-primary/25 transition-transform hover:scale-105 duration-300"
          />
          <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground tracking-tight">
            {APP_NAME}
          </h1>
          <p className="text-muted-foreground text-xs font-medium mt-1.5 tracking-wide">
            {APP_TAGLINE}
          </p>
        </div>

        <Form {...form}>
          <form onSubmit={submitLogin} className="w-full space-y-4">
            <FormField
              control={form.control}
              name="password"
              rules={{ required: t("请输入密码") }}
              render={({ field }) => (
                <FormItem className="space-y-0">
                  <FormControl>
                    <div className="relative group">
                      <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                      <Input
                        type={showPassword ? "text" : "password"}
                        placeholder={t("请输入访问密码")}
                        className="h-11 pl-10 pr-10 bg-muted/40 border-border text-foreground placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-primary/30 transition-all rounded-xl text-sm"
                        disabled={loading}
                        autoFocus
                        onKeyDown={(event) => {
                          if (
                            event.key !== "Enter" ||
                            event.nativeEvent.isComposing ||
                            loading
                          ) {
                            return;
                          }
                          event.preventDefault();
                          submitLogin();
                        }}
                        {...field}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={
                          showPassword ? t("隐藏密钥") : t("显示密钥")
                        }
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                        tabIndex={-1}
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </FormControl>
                  <FormMessage className="text-center mt-2 text-xs" />
                </FormItem>
              )}
            />
            <Button
              type="submit"
              className="w-full h-11 rounded-xl font-semibold text-sm shadow-md shadow-primary/20 active:scale-[0.99] gap-2"
              disabled={loading}
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <span>{t("进入系统")}</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </Button>
          </form>
        </Form>
      </div>
    </div>
  );
}

export default function LoginPage() {
  useLocale();
  return (
    <div className="relative min-h-screen flex flex-col items-center justify-between p-4 sm:p-6 bg-background text-foreground overflow-hidden">
      {/* Riverstone architectural backdrop */}
      <div className="pointer-events-none fixed inset-0 z-0">
        <div className="absolute inset-0 vault-grid-pattern opacity-[0.38] dark:opacity-[0.22]" />
        <div className="absolute inset-x-0 top-0 h-80 bg-linear-to-b from-primary/[0.08] via-transparent to-transparent" />
      </div>

      {/* Top utility bar */}
      <div className="relative z-10 w-full max-w-5xl flex items-center justify-end gap-2">
        <LanguageSelect compact className="w-36 bg-card/80" />
        <ThemeToggle />
      </div>

      <Suspense
        fallback={
          <div className="flex-1 flex flex-col items-center justify-center w-full max-w-[320px] z-10">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        }
      >
        <LoginContent />
      </Suspense>

      <div className="relative z-10 w-full">
        <Footer />
      </div>
    </div>
  );
}
