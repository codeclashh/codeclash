import { resultsRouter } from "./results";
import { roomsRouter } from "./rooms";
import { libraryRouter } from "./library";
import { mediaRouter } from "./media";
import { collectionRouter } from "./collection";
import { quizzesRouter } from "./quizzes";
import { Router } from "express";
import { answerRouter } from "./answer";
import { cacheStatsRouter } from "./cacheStats";
import { leaderboardRouter } from "./leaderboard";
import { questionsRouter } from "./questions";

export const apiRouter = Router();

apiRouter.use(questionsRouter);
apiRouter.use(answerRouter);
apiRouter.use(leaderboardRouter);
apiRouter.use(cacheStatsRouter);
apiRouter.use(quizzesRouter);
apiRouter.use(libraryRouter);
apiRouter.use(mediaRouter);
apiRouter.use(collectionRouter);
apiRouter.use(roomsRouter);
apiRouter.use(resultsRouter);
