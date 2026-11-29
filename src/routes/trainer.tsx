import { createFileRoute } from "@tanstack/react-router";
import TrainerPage from "@/components/trainer/TrainerPage";

export const Route = createFileRoute("/trainer")({
  component: TrainerPage,
});
