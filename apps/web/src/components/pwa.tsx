"use client";

import { useEffect, useState } from "react";
import { LogoMark } from "@/components/logo";
import { toast } from "@/components/toast";
import { ehIOS, instalado, registrarSW } from "@/lib/push-client";

/**
 * Registra o service worker (public/sw.js) depois que a página terminou de carregar, sem disputar rede com ela.
 * Fica no layout raiz: vale para o site e para o painel.
 */
export function PwaRegistro() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    const registrar = () => registrarSW().catch((e) => console.warn("service worker:", e));
    if (document.readyState === "complete") registrar();
    else window.addEventListener("load", registrar, { once: true });
  }, []);
  return null;
}

type PedidoInstalacao = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const ADIADO = "sr-instalar-adiado";
const VISITAS = "sr-visitas";
const ESPERA_MS = 30 * 24 * 3600 * 1000;

function lerNumero(chave: string): number {
  try {
    return Number(localStorage.getItem(chave)) || 0;
  } catch {
    return 0;
  }
}

function gravar(chave: string, valor: string) {
  try {
    localStorage.setItem(chave, valor);
  } catch {}
}

/** Conta uma visita por sessão do navegador (não por página). */
function contarVisita(): number {
  try {
    if (!sessionStorage.getItem(VISITAS)) {
      sessionStorage.setItem(VISITAS, "1");
      gravar(VISITAS, String(lerNumero(VISITAS) + 1));
    }
  } catch {}
  return lerNumero(VISITAS);
}

/**
 * Convite discreto para instalar o Saracura como app. Aparece a partir da 2ª visita, some por 30 dias em
 * "Agora não" e nunca aparece com o app já instalado. No Chrome, Edge e Android usa o pedido do próprio navegador;
 * no iPhone e iPad, que não têm esse pedido, mostra o caminho pelo botão Compartilhar.
 */
export function InstalarApp() {
  const [pedido, setPedido] = useState<PedidoInstalacao | null>(null);
  const [ios, setIos] = useState(false);
  const [fechado, setFechado] = useState(true);

  useEffect(() => {
    // na tela "sem conexão" o foco é outro
    if (instalado() || location.pathname === "/offline") return;
    const visitas = contarVisita();
    const podeMostrar = visitas >= 2 && Date.now() - lerNumero(ADIADO) > ESPERA_MS;
    const aoPedir = (e: Event) => {
      e.preventDefault(); // guarda o pedido para mostrar no nosso cartão, em vez da barra do navegador
      setPedido(e as PedidoInstalacao);
      if (podeMostrar) setFechado(false);
    };
    const aoInstalar = () => {
      setFechado(true);
      setPedido(null);
      toast("ok", "Saracura instalado. Abra pela tela de início ou pelo menu de apps.");
    };
    window.addEventListener("beforeinstallprompt", aoPedir);
    window.addEventListener("appinstalled", aoInstalar);
    // iPhone e iPad não avisam: mostramos as instruções (o Safari só instala pelo botão Compartilhar)
    if (ehIOS() && podeMostrar) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- depende do aparelho, só conhecido depois da hidratação
      setIos(true);
      setFechado(false);
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", aoPedir);
      window.removeEventListener("appinstalled", aoInstalar);
    };
  }, []);

  if (fechado || (!pedido && !ios)) return null;

  const adiar = () => {
    gravar(ADIADO, String(Date.now()));
    setFechado(true);
  };
  const instalar = async () => {
    if (!pedido) return;
    await pedido.prompt();
    const { outcome } = await pedido.userChoice;
    setPedido(null);
    if (outcome !== "accepted") adiar();
  };

  return (
    <aside className="sr-instalar" aria-labelledby="sr-instalar-t">
      <span className="sr-instalar-icone">
        <LogoMark size={36} />
      </span>
      <div className="sr-instalar-texto">
        <p id="sr-instalar-t" className="sr-instalar-titulo">
          Instale o Saracura
        </p>
        {ios ? (
          <p className="sr-small">
            Toque em <IconeCompartilhar /> <strong>Compartilhar</strong> e depois em{" "}
            <strong>Adicionar à Tela de Início</strong>. Assim você recebe alertas no iPhone e abre o kit 72 horas sem
            internet.
          </p>
        ) : (
          <p className="sr-small">Abre como app, recebe alertas e mostra o kit 72 horas mesmo sem internet.</p>
        )}
      </div>
      <div className="sr-instalar-acoes">
        {ios ? (
          <button type="button" className="sr-button sr-button-sm" onClick={adiar}>
            Entendi
          </button>
        ) : (
          <>
            <button type="button" className="sr-button sr-button-sm" onClick={instalar}>
              Instalar
            </button>
            <button type="button" className="sr-button sr-button-sm sr-button-ghost" onClick={adiar}>
              Agora não
            </button>
          </>
        )}
      </div>
    </aside>
  );
}

/** O ícone de compartilhar do iOS (quadrado com seta para cima), para a pessoa achar o botão certo */
export function IconeCompartilhar() {
  return (
    <svg
      className="sr-icone-inline"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v12M8 7l4-4 4 4M7 11H5v10h14V11h-2" />
    </svg>
  );
}
