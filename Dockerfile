# The whole app, no local toolchain. `yarn demo` needs no keys; a real run reads
# LLM_* / EMBEDDINGS_* / TAVILY_API_KEY from the environment or an env file.
#
#   docker build -t langgraph-research .
#   docker run --rm -e DEMO_MODE=1 langgraph-research                   # scripted demo
#   docker run --rm --env-file .env langgraph-research "what is LangGraph?"
FROM node:20 AS build
WORKDIR /app

RUN corepack enable

# Manifests first: the dependency layer is cached until yarn.lock changes.
COPY package.json yarn.lock .yarnrc.yml ./
COPY .yarn/releases ./.yarn/releases
RUN yarn install --immutable

COPY tsconfig.json biome.json langgraph.json ./
COPY src ./src
RUN yarn build

FROM node:20-slim
WORKDIR /app
ENV NODE_ENV=production CHECKPOINTER=memory

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./

ENTRYPOINT ["node", "dist/index.js"]
CMD ["Compare LangGraph's ToolNode with a hand-written tool-calling loop."]
