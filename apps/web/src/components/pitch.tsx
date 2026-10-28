"use client";

import { ALERT_LEVELS, type AlertLevel, LEVEL_HINT, LEVEL_META } from "@saracura/core";
import { animate, motion, useInView, useReducedMotion } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { LevelBadge } from "./level-badge";
import { PLANO_MODELO } from "@/lib/plano-modelo";

/** O que o Saracura faz quando um município entra em cada nível (regras da migration 16 e da tela de contatos). */
const FAZ: Record<AlertLevel, string[]> = {
  normal: [
    "Os setores continuam sendo avaliados a cada nova leitura de chuva e a cada aviso do INMET.",
    "Quem estava recebendo alerta ou alerta máximo recebe o e-mail de volta ao normal.",
    "A ocorrência aberta passa a “monitorando” e fica aberta até a equipe encerrar.",
  ],
  atencao: [
    "E-mail para os contatos que escolheram receber atenção, com o número de pessoas nos setores afetados.",
    "Os setores em atenção aparecem no mapa da sala de situação, com as escolas, unidades de saúde e abrigos dentro ou perto deles.",
    "A ocorrência só abre sozinha neste nível se a equipe escolher assim.",
  ],
  alerta: [
    "E-mail para os contatos que escolheram alerta, como vem marcado para cada pessoa nova.",
    "A ocorrência abre sozinha (opção recomendada) já com o checklist do plano de contingência para alerta.",
    "O mesmo nível não gera outro e-mail para a mesma pessoa em 30 minutos.",
  ],
  alerta_maximo: [
    "E-mail para os contatos que escolheram alerta máximo, enviado mesmo que outro tenha saído há pouco.",
    "Se já existe ocorrência, ela sobe de nível e ganha as ações de alerta máximo do plano.",
    "Cada ação marcada pela equipe entra na linha do tempo da ocorrência, com hora e autor.",
  ],
};

/** Escolha um nível e veja o que o painel faz: avisos, ocorrência e as ações sugeridas do plano. */
export function LevelSimulator() {
  const [nivel, setNivel] = useState<AlertLevel>("alerta");
  const parado = useReducedMotion();

  return (
    <div className="sr-sim">
      <div className="sr-sim-bar" role="group" aria-label="Escolha um nível">
        {ALERT_LEVELS.map((n) => (
          <button
            key={n}
            type="button"
            className={`sr-sim-step sr-sim-${n}`}
            aria-pressed={nivel === n}
            onClick={() => setNivel(n)}
          >
            {nivel === n && (
              <motion.span
                layoutId="sr-sim-bg"
                className="sr-sim-step-bg"
                transition={parado ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
              />
            )}
            <span className="sr-sim-step-text">
              <span aria-hidden="true">{LEVEL_META[n].shape}</span> {LEVEL_META[n].label}
            </span>
          </button>
        ))}
      </div>

      {/* Os quatro níveis ficam empilhados na mesma célula: o cartão tem a altura do maior e nada muda de lugar */}
      <div className="sr-sim-stack" aria-live="polite">
        {ALERT_LEVELS.map((n) => {
          const ativo = n === nivel;
          const acoes = n === "normal" ? [] : PLANO_MODELO[n].slice(0, 3);
          return (
            <motion.div
              key={n}
              className="sr-sim-body"
              aria-hidden={!ativo}
              inert={!ativo}
              initial={false}
              animate={ativo ? { opacity: 1, y: 0 } : { opacity: 0, y: parado ? 0 : 8 }}
              transition={{ duration: parado ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              <p className="sr-sim-hint">
                <LevelBadge level={n} /> <span>{LEVEL_HINT[n]}</span>
              </p>
              <p className="sr-sim-label">O que o painel faz</p>
              <ul className="sr-sim-list">
                {FAZ[n].map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
              {acoes.length > 0 && (
                <>
                  <p className="sr-sim-label">Primeiras ações do plano sugerido</p>
                  <ul className="sr-sim-checks">
                    {acoes.map((t) => (
                      <li key={t}>
                        <span className="sr-sim-box" aria-hidden="true" />
                        {t}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}

const fmt = new Intl.NumberFormat("pt-BR");

/** Número que conta de zero até o valor quando aparece na tela. */
export function CountUp({ value, sufixo }: { value: number; sufixo?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const visto = useInView(ref, { once: true, margin: "0px 0px -40px 0px" });
  const parado = useReducedMotion();
  const [v, setV] = useState(parado ? value : 0);

  useEffect(() => {
    if (!visto || parado) return;
    const c = animate(0, value, { duration: 1.4, ease: [0.22, 1, 0.36, 1], onUpdate: (x) => setV(Math.round(x)) });
    return () => c.stop();
  }, [visto, parado, value]);

  return (
    <span ref={ref} className="sr-pitch-num-value">
      <span aria-hidden="true">
        {fmt.format(parado ? value : v)}
        {sufixo}
      </span>
      <span className="sr-visually-hidden">
        {fmt.format(value)}
        {sufixo}
      </span>
    </span>
  );
}

/** Bloco que entra ao rolar, com atraso pela posição na grade. */
export function Reveal({ children, i = 0, className }: { children: ReactNode; i?: number; className?: string }) {
  const parado = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={parado ? false : { opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -60px 0px" }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1], delay: parado ? 0 : (i % 3) * 0.07 }}
    >
      {children}
    </motion.div>
  );
}
