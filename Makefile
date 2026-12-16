SERVER ?= dvs-server
REMOTE_DIR ?= blend-in
REPO_URL ?= https://github.com/DomSperanza/blend-in.git
PORT ?= 3000

CRON_LINE = * * * * * $$HOME/$(REMOTE_DIR)/scripts/server-deploy.sh >/dev/null 2>&1

.PHONY: help dev test deploy redeploy status logs deploy-log backup setup-server

help:
	@echo "make dev           Run locally at http://localhost:$(PORT) (restarts on changes)"
	@echo "make test          Run the API tests"
	@echo "make deploy        Push main to GitHub and deploy it right away"
	@echo "                   (pushing alone also deploys, within about a minute)"
	@echo "make redeploy      Rebuild on the server even if nothing changed"
	@echo "make status        Show the container on $(SERVER)"
	@echo "make logs          Follow the server's container logs"
	@echo "make deploy-log    Show recent automatic deploys"
	@echo "make backup        Download a copy of the live database to backups/"
	@echo "make setup-server  One-time: make the server pull from GitHub every minute"

dev:
	PORT=$(PORT) npm run dev

test:
	npm test

deploy:
	git push origin main
	ssh $(SERVER) '$(REMOTE_DIR)/scripts/server-deploy.sh'

redeploy:
	ssh $(SERVER) '$(REMOTE_DIR)/scripts/server-deploy.sh --force'

status:
	ssh $(SERVER) 'cd $(REMOTE_DIR) && docker compose ps && echo && echo "Deployed commit: $$(git log -1 --format="%h %s" $$(cat .deployed-commit))"'

logs:
	ssh -t $(SERVER) 'cd $(REMOTE_DIR) && docker compose logs -f --tail=50'

deploy-log:
	ssh $(SERVER) 'tail -n 30 blend-in-deploy.log'

# Takes a consistent snapshot inside the container (safe while it's running),
# then copies it here.
backup:
	@mkdir -p backups
	ssh $(SERVER) 'cd $(REMOTE_DIR) && docker compose exec -T app node --disable-warning=ExperimentalWarning -e \
		"const {DatabaseSync}=require(\"node:sqlite\"); const db=new DatabaseSync(\"/data/blend-in.db\"); \
		 require(\"fs\").rmSync(\"/data/backup.db\",{force:true}); db.exec(\"VACUUM INTO \x27/data/backup.db\x27\")" && \
		docker compose cp app:/data/backup.db /tmp/blend-in-backup.db >/dev/null'
	scp -q $(SERVER):/tmp/blend-in-backup.db backups/blend-in-$$(date +%Y%m%d-%H%M%S).db
	@ls -la backups | tail -3

setup-server:
	ssh $(SERVER) 'set -e; mkdir -p $(REMOTE_DIR) && cd $(REMOTE_DIR) && \
		if [ ! -d .git ]; then git init -q -b main && git remote add origin $(REPO_URL); fi && \
		git fetch -q origin main && git reset -q --hard origin/main && \
		chmod +x scripts/server-deploy.sh && \
		( crontab -l 2>/dev/null | grep -vF "$(REMOTE_DIR)/scripts/server-deploy.sh"; echo "$(CRON_LINE)" ) | crontab - && \
		echo "Cron jobs:" && crontab -l && \
		scripts/server-deploy.sh --force'
