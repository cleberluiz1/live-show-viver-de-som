HOST ?= 127.0.0.1
PORT ?= 8081
PYTHON ?= python3

.DEFAULT_GOAL := help

.PHONY: help run serve urls check

help:
	@printf "LIVE SHOW by Viver de Som\n\n"
	@printf "Comandos:\n"
	@printf "  make run        Sobe o servidor estatico local\n"
	@printf "  make serve      Alias de make run\n"
	@printf "  make urls       Mostra as URLs do player e monitor\n"
	@printf "  make check      Valida a sintaxe dos scripts JS\n\n"
	@printf "Variaveis:\n"
	@printf "  HOST=127.0.0.1  Host usado pelo servidor\n"
	@printf "  PORT=8080       Porta usada pelo servidor\n\n"
	@printf "Exemplo:\n"
	@printf "  PORT=9000 make run\n"

run: serve

serve:
	@printf "Player:  http://$(HOST):$(PORT)/\n"
	@printf "Monitor: http://$(HOST):$(PORT)/monitor.html\n\n"
	$(PYTHON) -m http.server $(PORT) --bind $(HOST)

urls:
	@printf "Player:  http://$(HOST):$(PORT)/\n"
	@printf "Monitor: http://$(HOST):$(PORT)/monitor.html\n"

check:
	@node --check assets/js/app.js
	@node --check assets/js/monitor.js
	@node --check sw.js
	@printf "OK: scripts validos.\n"
