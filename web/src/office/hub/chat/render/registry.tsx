// The tool-call renderers CopilotKit draws the chat's steps and cards with, by tool name (see
// agui.ts for the names). A step's renderer draws what the step shows when opened; a card's
// draws the whole card. Each gets the step itself as the call's arguments.

import type { ReactToolCallRenderer } from "@copilotkit/react-core/v2/headless";
import type { Activity, Card } from "../../../agents/types";
import { CallCard } from "../../../calls/CallCard";
import { SkillCard } from "../../../skills/SkillCard";
import { TeamProposalCard } from "../../../teams/TeamProposalCard";
import { ChartCard, ChoiceCard, FormCard, TableCard } from "./cards";
import { CommandBody, EditBody, LookBody, PlainBody } from "./steps";

type Props = { args: Partial<Activity> };

const step = (name: string, Body: (p: { step: Partial<Activity> }) => React.ReactElement | null): ReactToolCallRenderer<Activity> => ({
  name,
  render: ({ args }: Props) => <Body step={args} />,
});

const card = <T extends Card["type"]>(type: T, View: (p: { card: Extract<Card, { type: T }> }) => React.ReactElement | null): ReactToolCallRenderer<Activity> => ({
  name: `polly_ui_${type}`,
  render: ({ args }: Props) => (args.card?.type === type ? <View card={args.card as Extract<Card, { type: T }>} /> : null),
});

export const RENDERERS: ReactToolCallRenderer<Activity>[] = [
  step("acp_edit", EditBody),
  step("acp_delete", EditBody),
  step("acp_move", EditBody),
  step("acp_execute", CommandBody),
  step("acp_read", LookBody),
  step("acp_search", LookBody),
  step("acp_fetch", LookBody),
  card("table", TableCard),
  card("chart", ChartCard),
  card("choice", ChoiceCard),
  card("form", FormCard),
  card("team_proposal", TeamProposalCard),
  card("call", CallCard),
  card("skill", SkillCard),
  // Thoughts and every other step: the step's own text.
  step("*", PlainBody),
];
