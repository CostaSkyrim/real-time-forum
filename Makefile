.PHONY: run gitDB db-init db-reset db-clean quickstart cleanstart db-populate check-deps install-deps setup
DB_FOLDER=data
DB_FILE=data/forum.db
FORUM_SCHEMA=sql/schema.sql
CERTS_DIR=certs
CERT_FILE=$(CERTS_DIR)/cert.pem
KEY_FILE=$(CERTS_DIR)/key.pem

# define load_env
# 	$(eval include .env)
# 	$(eval export $(shell sed 's/=.*//' .env))
# endef

quickstart:
	@$(MAKE) db-init && go run app/main.go

run:
	go run app/main.go

gen-certs:
	@if [ ! -f $(CERT_FILE) ] || [ ! -f $(KEY_FILE) ]; then \
		echo "Generating SSL certificates..."; \
		mkdir -p $(CERTS_DIR); \
		openssl req -x509 -newkey rsa:4096 -keyout $(KEY_FILE) -out $(CERT_FILE) -days 365 -nodes -subj "/CN=localhost"; \
		echo "Certificates generated in $(CERTS_DIR)/"; \
	else \
		echo "SSL Certificates already exist"; \
	fi

clean-certs:
	@if [ -f $(CERT_FILE) ] || [ -f $(KEY_FILE) ]; then \
		echo "Deleting SSL certificates..."; \
		rm -f $(CERT_FILE) $(KEY_FILE); \
		echo "Certificates deleted"; \
	else \
		echo "No certificates found"; \
	fi

gitDB:
	persistence/*
	git commit -m "$(m)"
	git push

db-init:
	@if [ ! -f $(DB_FILE) ]; then \
		echo "Creating database..."; \
		mkdir -p $(DB_FOLDER); \
		mkdir -p $(DB_FOLDER)/images; \
		sqlite3 $(DB_FILE) < $(FORUM_SCHEMA); \
		echo "Database initialized."; \
	else \
		echo "Database already exists."; \
	fi

# WARNING: Deletes all data!
cleanstart:
	@$(MAKE) keystart

# WARNING: Deletes all data!
realcleanstart:
	@$(MAKE) db-reset
	@$(MAKE) db-populate
	# @$(call load_env)
	go run app/main.go

# WARNING: Deletes all data!
keystart:
	@$(MAKE) gen-certs
	@$(MAKE) realcleanstart

db-reset:
	@$(MAKE) db-clean
	@$(MAKE) db-init
	echo "Database reset."

db-clean:
	rm -rf $(DB_FOLDER)
	echo "Database deleted."

db-populate:
	go run app/main.go "populate"

db-test:
	@$(MAKE) db-clean
	@if [ ! -f data/test_forum.db ]; then \
		echo "Creating database..."; \
		mkdir -p data; \
		mkdir -p $(DB_FOLDER)/images; \
		sqlite3 data/test_forum.db < $(FORUM_SCHEMA); \
		echo "Database initialized."; \
	else \
		echo "Database already exists."; \
	fi
	# go test ./persistence/database

# Platform detection
UNAME_S := $(shell uname -s)
LINUX_DEPS = sqlite3 openssl build-essential
MAC_DEPS = sqlite3 openssl

# Check dependencies
check-deps:
	@echo "Checking dependencies..."
	@which go >/dev/null || (echo "Go is not installed. Run make install-deps" && exit 1)
	@which sqlite3 >/dev/null || (echo "sqlite3 is not installed. Run make install-deps" && exit 1)
	@which openssl >/dev/null || (echo "openssl is not installed. Run make install-deps" && exit 1)
	@echo "All dependencies are installed."

# Install dependencies
install-deps:
	@echo "Installing dependencies for $(UNAME_S)..."
	@if [ "$(UNAME_S) = "Linux" ]; then \
		if command -v apt-get >/dev/null; then
			sudo apt-get update && sudo apt-get install -y $(LINUX_DEPS); \
		elif command -v yum >/dev/null; then \
			sudo yum install -y sqlite3 openssl-devel gcc; \
		elif command -v apk >/dev/null; then \
			sudo apk add sqlite3 openssl build-base; \
		else \
			echo "Unsupported Linux package manager."
			exit 1; \
		fi \
	elif [ "$(UNAME_S) = "Darwin" ]; then \
		if command -v brew >/dev/null; then \
			brew install sqlite3 openssl; \
		else \
			echo "Please install Homebrew first"; \
			exit 1; \
		fi \
	else \
		echo "Unsupported OS, please install sqlite3 and openssl manually"; \
		exit 1; \
	fi
	@echo "Dependencies installed."

# One time setup
setup: install-deps
	@$(MAKE) gen-certs
	@$(MAKE) db-init
	@echo "Setup complete!"
