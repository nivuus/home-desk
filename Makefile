# Package Nivuus home-desk — cibles de test.
#
# TROIS SUITES, DELIBEREMENT SEPAREES.
#
# `test` couvre le PACKAGE : manifeste, hook d'installation, portabilite et
# fraicheur de dist/. Scripts autonomes, python3 + PyYAML seulement, comme dans
# le depot installer — c'est ce qui permet de les lancer sur une machine qui
# n'a rien d'autre, y compris la cible d'installation.
#
# `test-app` couvre l'APPLICATION : fichiers vitest, qui exigent Node et
# 115 Mo de node_modules. Les melanger rendrait le package intestable partout
# ou Node n'est pas installe — c'est-a-dire sur la cible.
#
# `test-composant` couvre l'INTEGRATION `custom_components/home_desk` : elle
# exige un environnement virtuel et tire Home Assistant en dependance (voir
# tests/composant/requirements.txt), donc ni `test` (qui doit rester
# lancable sur la cible d'installation) ni `test-app` (qui n'a rien a voir
# avec Home Assistant) ne peuvent l'accueillir sans perdre ce qui les rend
# lancables la ou elles le sont.
# The pinned pytest-homeassistant release requires Python >= 3.14.2; the
# target checks it itself and names the complete gesture before failing (see
# the guard at the top of `test-composant`), rather than leaving a wall of
# `pip install` errors with no way out.
#
# NIVUUS_INSTALLER_DIR fait valider le manifeste par le VRAI parseur du moteur.
#   make test NIVUUS_INSTALLER_DIR=$$HOME/Projects/Nivuus/packages/installer

PACKAGE_DIR := $(CURDIR)
PYTHON ?= python3
COMPOSANT_VENV := $(PACKAGE_DIR)/.venv-composant

.PHONY: test test-app test-motion test-composant contrat help

help:
	@grep -E '^[a-zA-Z_-]+:.*' $(MAKEFILE_LIST) | sed 's/:.*//' | sort

test:
	@for t in test_manifest_contract test_install_hook test_dist_portable test_portabilite_app test_dist_a_jour test_contrat_embarque; do \
	    echo "--- $$t"; \
	    $(PYTHON) $(PACKAGE_DIR)/tests/$$t.py || exit 1; \
	done

test-app:
	cd $(PACKAGE_DIR)/app && npm test

# The motion bench: the real bundle in headless Chromium against a fake Home
# Assistant, time stepped one 60 Hz frame at a time (docs/claude/motion-bench.md).
# Apart from test-app because it needs a browser on top of node_modules:
# `npx playwright install chromium` once.
test-motion:
	cd $(PACKAGE_DIR)/app && npm run test:motion

# Correction de la ronde 1 (Important 2) : sans cette garde, un python3
# < 3.14 produit un mur de `pip install` (49 versions ignorees, une par une)
# ou "Requires-Python >= 3.14" se noie — et qui ne dit jamais quoi faire.
# La garde teste l'interpreteur qui va REELLEMENT tourner : celui du venv
# s'il existe deja (un `.venv-composant` cree en 3.13 refait le meme mur
# meme avec PYTHON=python3.14, puisque `test -d ... ||` court-circuite sa
# recreation), sinon $(PYTHON). Message : le geste COMPLET, pas seulement
# la variable a passer.
test-composant:
	@interpreteur=$$( [ -x $(COMPOSANT_VENV)/bin/python3 ] && echo $(COMPOSANT_VENV)/bin/python3 || echo $(PYTHON) ); \
	if ! $$interpreteur -c 'import sys; sys.exit(0 if sys.version_info >= (3, 14, 2) else 1)' 2>/dev/null; then \
	    echo "test-composant needs Python >= 3.14.2 ($$interpreteur does not qualify): tests/composant/requirements.txt pins a pytest-homeassistant release that requires it."; \
	    echo "Complete gesture: rm -rf $(COMPOSANT_VENV) && make test-composant PYTHON=<python3.14.2 or newer>"; \
	    exit 1; \
	fi
	@if [ -d $(COMPOSANT_VENV)/lib ] && find $(COMPOSANT_VENV)/lib -maxdepth 3 -name 'pytest_homeassistant_custom_component' | grep -q .; then \
	    echo "$(COMPOSANT_VENV) still holds pytest-homeassistant-custom-component, which must not be installed next to pytest-homeassistant (overlapping fixtures)."; \
	    echo "Complete gesture: rm -rf $(COMPOSANT_VENV) && make test-composant PYTHON=<python3.14.2 or newer>"; \
	    exit 1; \
	fi
	@test -d $(COMPOSANT_VENV) || $(PYTHON) -m venv $(COMPOSANT_VENV)
	@$(COMPOSANT_VENV)/bin/pip install -q -r $(PACKAGE_DIR)/tests/composant/requirements.txt
	@$(COMPOSANT_VENV)/bin/pytest $(PACKAGE_DIR)/tests/composant -q

# Le composant embarque sa copie de contrat/ : depose dans
# config/custom_components/, il ne voit pas le depot. `make test` verifie
# qu'elle est identique a la source (tests/test_contrat_embarque.py), dont la
# liste FICHIERS vient du meme glob que la boucle ci-dessous : deux
# enumerations recopiees a la main divergeraient en silence des qu'un fichier
# est ajoute a contrat/.
contrat:
	@mkdir -p $(PACKAGE_DIR)/custom_components/home_desk/contrat
	@n=0; \
	for f in $(PACKAGE_DIR)/contrat/*.json; do \
	    cp $$f $(PACKAGE_DIR)/custom_components/home_desk/contrat/; \
	    n=$$((n+1)); \
	done; \
	echo "contrat embarque : $$n fichiers"
