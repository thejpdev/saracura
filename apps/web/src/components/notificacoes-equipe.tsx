"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { removerAparelho, salvarNotificacoes } from "@/app/painel/notificacoes/actions";
import { LevelBadge } from "@/components/level-badge";
import { ConfirmDialog } from "@/components/modal";
import { IconeCompartilhar } from "@/components/pwa";
import { IconeSino } from "@/components/receber-alertas";
import { toast } from "@/components/toast";
import { dateTime } from "@/lib/format";
import {
  PushErro,
  assinaturaAtual,
  inscreverAparelho,
  iosPrecisaInstalar,
  municipiosSeguidos,
  nomeAparelho,
  sha256,
  suportaPush,
} from "@/lib/push-client";
import type { AparelhoPush } from "@/lib/types";

const TIPOS = [
  {
    id: "nivel",
    titulo: "Mudança de nível do município",
    texto: "Quando um município sobe de nível pelos limiares da sua equipe.",
  },
  { id: "rio", titulo: "Rio passou de uma cota", texto: "Quando a régua de uma estação passa da cota que a equipe definiu." },
  { id: "ocorrencia", titulo: "Ocorrência aberta", texto: "Quando o Saracura abre uma ocorrência sozinho, com o checklist do plano." },
  { id: "normal", titulo: "Voltou ao normal", texto: "Quando um município ou rio que estava avisado volta ao normal." },
] as const;
const NIVEIS = ["atencao", "alerta", "alerta_maximo"] as const;
const PADRAO = { tipos: ["nivel", "rio", "ocorrencia"], nivel_min: "alerta" as const };

type Suporte = "verificando" | "sem-suporte" | "ios-instalar" | "bloqueado" | "ok";

export function NotificacoesAparelho({ org, aparelhos }: { org: string; aparelhos: AparelhoPush[] }) {
  const router = useRouter();
  const [suporte, setSuporte] = useState<Suporte>("verificando");
  const [minhaChave, setMinhaChave] = useState<string | null>(null);
  const [nome, setNome] = useState("este aparelho");
  const [ocupado, setOcupado] = useState(false);
  const [remover, setRemover] = useState<AparelhoPush | null>(null);
  const [desativar, setDesativar] = useState(false);

  const este = useMemo(() => aparelhos.find((a) => a.chave === minhaChave), [aparelhos, minhaChave]);
  const outros = aparelhos.filter((a) => a.chave !== minhaChave);
  const [tipos, setTipos] = useState<string[]>(PADRAO.tipos);
  const [nivelMin, setNivelMin] = useState<string>(PADRAO.nivel_min);

  // o que está salvo para este aparelho vira o ponto de partida do formulário
  useEffect(() => {
    if (!este) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- o aparelho só é reconhecido depois da hidratação
    setTipos(este.tipos);
    setNivelMin(este.nivel_min);
  }, [este]);

  useEffect(() => {
    let vivo = true;
    (async () => {
      setNome(nomeAparelho());
      if (iosPrecisaInstalar()) return setSuporte("ios-instalar");
      if (!suportaPush()) return setSuporte("sem-suporte");
      const sub = await assinaturaAtual().catch(() => null);
      const chave = sub ? await sha256(sub.endpoint) : null;
      if (!vivo) return;
      setMinhaChave(chave);
      setSuporte(Notification.permission === "denied" ? "bloqueado" : "ok");
    })();
    return () => {
      vivo = false;
    };
  }, []);

  const ativo = Boolean(este) && suporte === "ok";
  const mudou =
    ativo && este && (nivelMin !== este.nivel_min || [...tipos].sort().join() !== [...este.tipos].sort().join());
  const podeEditar = suporte === "ok";

  const trocarTipo = (id: string) => setTipos((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));

  const salvar = async () => {
    if (tipos.length === 0) {
      toast("erro", "Escolha pelo menos um tipo de aviso, ou desative as notificações.");
      return;
    }
    setOcupado(true);
    try {
      const inscricao = await inscreverAparelho();
      const r = await salvarNotificacoes(org, inscricao, nomeAparelho(), { tipos, nivel_min: nivelMin });
      if (r?.erro) throw new PushErro(r.erro);
      setMinhaChave(await sha256(inscricao.endpoint));
      toast("ok", ativo ? "Preferências salvas." : "Pronto. Este aparelho passa a receber os avisos que você escolheu.");
      router.refresh();
    } catch (e) {
      toast("erro", e instanceof PushErro ? e.message : "Não foi possível salvar agora. Tente de novo.");
      if (typeof Notification !== "undefined" && Notification.permission === "denied") setSuporte("bloqueado");
    } finally {
      setOcupado(false);
    }
  };

  const confirmarDesativar = async () => {
    setDesativar(false);
    setOcupado(true);
    try {
      const sub = await assinaturaAtual();
      if (sub) {
        const r = await removerAparelho(org, { endpoint: sub.endpoint });
        if (r?.erro) throw new PushErro(r.erro);
        // a mesma inscrição do navegador serve aos alertas públicos: só desfaz se não houver município seguido
        if (municipiosSeguidos().length === 0) await sub.unsubscribe().catch(() => {});
      }
      setMinhaChave(null);
      setTipos(PADRAO.tipos);
      setNivelMin(PADRAO.nivel_min);
      toast("ok", "Notificações desativadas neste aparelho.");
      router.refresh();
    } catch (e) {
      toast("erro", e instanceof PushErro ? e.message : "Não foi possível desativar agora. Tente de novo.");
    } finally {
      setOcupado(false);
    }
  };

  const confirmarRemover = async () => {
    const alvo = remover;
    setRemover(null);
    if (!alvo) return;
    const r = await removerAparelho(org, { id: alvo.id });
    if (r?.erro) toast("erro", r.erro);
    else {
      toast("ok", `${alvo.aparelho ?? "Aparelho"} removido.`);
      router.refresh();
    }
  };

  const testar = async () => {
    try {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification("Teste do Saracura", {
        body: "É assim que os avisos do painel aparecem neste aparelho. Toque para abrir o painel.",
        icon: "/icone-192.png",
        badge: "/badge-96.png",
        // tag nova a cada toque: com a mesma tag, o Windows e o Android trocam a anterior em silêncio e nada aparece
        tag: `teste-${Date.now()}`,
        data: { url: "/painel/notificacoes" },
      });
    } catch {
      toast("erro", "Não foi possível mostrar o teste. Confira se as notificações estão liberadas.");
    }
  };

  return (
    <>
      <section className="sr-card sr-push" aria-labelledby="este-aparelho">
        <h2 id="este-aparelho" className="sr-visually-hidden">
          Este aparelho
        </h2>
        <Status suporte={suporte} ativo={ativo} nome={nome} desde={este?.criado_em} ultimo={este?.enviado_em}>
          {ativo && (
            <>
              <button type="button" className="sr-button sr-button-sm sr-button-ghost" onClick={testar}>
                Mostrar um teste
              </button>
              <button
                type="button"
                className="sr-button sr-button-sm sr-button-ghost"
                onClick={() => setDesativar(true)}
                disabled={ocupado}
              >
                Desativar
              </button>
            </>
          )}
        </Status>

        <fieldset className="sr-plain sr-push-grupo" disabled={!podeEditar || ocupado}>
          <legend className="sr-push-legenda">O que avisar</legend>
          <div className="sr-push-opcoes">
            {TIPOS.map((t) => (
              <label key={t.id} className="sr-push-opcao">
                <input type="checkbox" checked={tipos.includes(t.id)} onChange={() => trocarTipo(t.id)} />
                <span>
                  <span className="sr-push-opcao-titulo">{t.titulo}</span>
                  <span className="sr-small sr-muted">{t.texto}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="sr-plain sr-push-grupo" disabled={!podeEditar || ocupado}>
          <legend className="sr-push-legenda">A partir de qual nível</legend>
          <div className="sr-push-niveis" role="radiogroup" aria-label="Nível mínimo">
            {NIVEIS.map((n) => (
              <label key={n} className={`sr-push-nivel${nivelMin === n ? " is-on" : ""}`}>
                <input type="radio" name="nivel_min" value={n} checked={nivelMin === n} onChange={() => setNivelMin(n)} />
                <LevelBadge level={n} />
                <span className="sr-small sr-muted">{n === "alerta_maximo" ? "só o mais grave" : "ou acima"}</span>
              </label>
            ))}
          </div>
          <p className="sr-small sr-muted">
            Vale para a mudança de nível e para os rios. Ocorrência aberta e volta ao normal avisam sempre que estiverem
            marcadas.
          </p>
        </fieldset>

        {podeEditar && (!ativo || mudou) && (
          <div className="sr-push-rodape">
            {!ativo && (
              <p className="sr-small sr-muted">O navegador vai pedir permissão para mostrar notificações do Saracura.</p>
            )}
            <button type="button" className="sr-button" onClick={salvar} disabled={ocupado || tipos.length === 0}>
              {ocupado ? "Salvando…" : ativo ? "Salvar preferências" : "Ativar neste aparelho"}
            </button>
          </div>
        )}
      </section>

      <section className="sr-card" aria-labelledby="outros">
        <h2 id="outros">Seus outros aparelhos</h2>
        {outros.length === 0 ? (
          <p className="sr-muted">
            Nenhum. Para receber também no celular, entre no painel por ele e ative nesta mesma tela.
          </p>
        ) : (
          <ul className="sr-push-aparelhos">
            {outros.map((a) => (
              <li key={a.id}>
                <span className="sr-push-aparelho-icone" aria-hidden="true">
                  <IconeSino ativo />
                </span>
                <div>
                  <p className="sr-push-aparelho-nome">{a.aparelho ?? "Aparelho sem nome"}</p>
                  <p className="sr-small sr-muted">
                    {resumoTipos(a.tipos)} · desde {dateTime(a.criado_em)}
                    {a.enviado_em ? ` · último aviso ${dateTime(a.enviado_em)}` : ""}
                  </p>
                </div>
                <button type="button" className="sr-button sr-button-sm sr-button-ghost" onClick={() => setRemover(a)}>
                  Remover
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        aberto={desativar}
        aoCancelar={() => setDesativar(false)}
        aoConfirmar={confirmarDesativar}
        titulo="Desativar as notificações neste aparelho?"
        mensagem="Você deixa de receber os avisos do painel aqui. Os e-mails e os outros aparelhos continuam como estão."
        botao="Desativar"
        perigo
      />
      <ConfirmDialog
        aberto={remover !== null}
        aoCancelar={() => setRemover(null)}
        aoConfirmar={confirmarRemover}
        titulo={`Remover ${remover?.aparelho ?? "este aparelho"}?`}
        mensagem="Ele deixa de receber os avisos do painel. Para voltar, é só ativar de novo nele."
        botao="Remover"
        perigo
      />
    </>
  );
}

function resumoTipos(tipos: string[]): string {
  const nomes = TIPOS.filter((t) => tipos.includes(t.id)).map((t) => t.titulo.toLowerCase());
  return nomes.length === TIPOS.length ? "todos os avisos" : nomes.join(", ");
}

function Status({
  suporte,
  ativo,
  nome,
  desde,
  ultimo,
  children,
}: {
  suporte: Suporte;
  ativo: boolean;
  nome: string;
  desde?: string;
  ultimo?: string | null;
  children?: React.ReactNode;
}) {
  let titulo: string;
  let texto: React.ReactNode;
  let classe = "is-inativo";
  if (suporte === "verificando") {
    titulo = "Verificando este aparelho…";
    texto = "";
  } else if (suporte === "ios-instalar") {
    titulo = "No iPhone, instale o Saracura primeiro";
    texto = (
      <>
        No Safari, toque em <IconeCompartilhar /> Compartilhar e em Adicionar à Tela de Início. Abra o Saracura pelo
        ícone novo e volte a esta tela.
      </>
    );
  } else if (suporte === "sem-suporte") {
    titulo = "Este navegador não recebe notificações";
    texto = "Use o Chrome, Edge, Firefox ou Safari atualizado, fora da janela anônima.";
  } else if (suporte === "bloqueado") {
    classe = "is-bloqueado";
    titulo = "Notificações bloqueadas neste navegador";
    texto = "Clique no cadeado ao lado do endereço, em Notificações escolha Permitir e recarregue a página.";
  } else if (ativo) {
    classe = "is-ativo";
    titulo = `Ativadas: ${nome}`;
    texto = `Desde ${dateTime(desde)}${ultimo ? ` · último aviso ${dateTime(ultimo)}` : " · nenhum aviso ainda"}`;
  } else {
    titulo = `Desativadas: ${nome}`;
    texto = "Escolha abaixo o que quer receber e ative.";
  }
  return (
    <div className={`sr-push-status ${classe}`} role="status">
      <span className="sr-push-status-icone" aria-hidden="true">
        <IconeSino ativo={ativo} />
      </span>
      <div className="sr-push-status-texto">
        <p className="sr-push-status-titulo">{titulo}</p>
        {texto && <p className="sr-small sr-muted">{texto}</p>}
      </div>
      {children && <div className="sr-push-status-acoes">{children}</div>}
    </div>
  );
}
