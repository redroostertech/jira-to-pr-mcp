#!/bin/bash

# Jira-to-PR MCP Server Setup Script
# This script configures the environment, database, and Claude Code integration

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$SCRIPT_DIR/.env"
ENV_EXAMPLE="$SCRIPT_DIR/.env.example"
CLAUDE_CONFIG="$HOME/.claude/claude_desktop_config.json"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}=====================================${NC}"
echo -e "${BLUE}  Jira-to-PR MCP Server Setup${NC}"
echo -e "${BLUE}=====================================${NC}"
echo ""

# ============================================
# Step 1: Environment Configuration
# ============================================
echo -e "${YELLOW}Step 1: Environment Configuration${NC}"
echo ""

if [ -f "$ENV_FILE" ]; then
    echo -e "${YELLOW}Warning: .env file already exists.${NC}"
    read -p "Overwrite existing .env? (y/N): " overwrite
    if [[ ! "$overwrite" =~ ^[Yy]$ ]]; then
        echo "Keeping existing .env file."
    else
        rm "$ENV_FILE"
    fi
fi

if [ ! -f "$ENV_FILE" ]; then
    echo "Creating .env file from template..."
    cp "$ENV_EXAMPLE" "$ENV_FILE"

    echo ""
    echo -e "${BLUE}Please provide your configuration:${NC}"
    echo ""

    # Jira Configuration
    echo -e "${GREEN}Jira Configuration:${NC}"
    read -p "  Jira Base URL (e.g., https://your-org.atlassian.net): " JIRA_BASE_URL
    read -p "  Jira Email: " JIRA_EMAIL
    read -sp "  Jira API Token: " JIRA_API_TOKEN
    echo ""

    # GitHub Configuration
    echo ""
    echo -e "${GREEN}GitHub Configuration:${NC}"
    read -sp "  GitHub Token (ghp_...): " GITHUB_TOKEN
    echo ""
    read -p "  GitHub Owner (org or username): " GITHUB_OWNER
    read -p "  GitHub Repository name: " GITHUB_REPO

    # Database Configuration
    echo ""
    echo -e "${GREEN}PostgreSQL Configuration:${NC}"
    read -p "  Database Host [localhost]: " DB_HOST
    DB_HOST=${DB_HOST:-localhost}
    read -p "  Database Port [5432]: " DB_PORT
    DB_PORT=${DB_PORT:-5432}
    read -p "  Database User [postgres]: " DB_USER
    DB_USER=${DB_USER:-postgres}
    read -sp "  Database Password: " DB_PASSWORD
    echo ""
    read -p "  Database Name [jira_to_pr_workflow]: " DB_NAME
    DB_NAME=${DB_NAME:-jira_to_pr_workflow}

    DATABASE_URL="postgresql://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT}/${DB_NAME}"

    # Update .env file
    if [[ "$OSTYPE" == "darwin"* ]]; then
        # macOS
        sed -i '' "s|JIRA_BASE_URL=.*|JIRA_BASE_URL=${JIRA_BASE_URL}|" "$ENV_FILE"
        sed -i '' "s|JIRA_EMAIL=.*|JIRA_EMAIL=${JIRA_EMAIL}|" "$ENV_FILE"
        sed -i '' "s|JIRA_API_TOKEN=.*|JIRA_API_TOKEN=${JIRA_API_TOKEN}|" "$ENV_FILE"
        sed -i '' "s|GITHUB_TOKEN=.*|GITHUB_TOKEN=${GITHUB_TOKEN}|" "$ENV_FILE"
        sed -i '' "s|GITHUB_OWNER=.*|GITHUB_OWNER=${GITHUB_OWNER}|" "$ENV_FILE"
        sed -i '' "s|GITHUB_REPO=.*|GITHUB_REPO=${GITHUB_REPO}|" "$ENV_FILE"
        sed -i '' "s|DATABASE_URL=.*|DATABASE_URL=${DATABASE_URL}|" "$ENV_FILE"
    else
        # Linux
        sed -i "s|JIRA_BASE_URL=.*|JIRA_BASE_URL=${JIRA_BASE_URL}|" "$ENV_FILE"
        sed -i "s|JIRA_EMAIL=.*|JIRA_EMAIL=${JIRA_EMAIL}|" "$ENV_FILE"
        sed -i "s|JIRA_API_TOKEN=.*|JIRA_API_TOKEN=${JIRA_API_TOKEN}|" "$ENV_FILE"
        sed -i "s|GITHUB_TOKEN=.*|GITHUB_TOKEN=${GITHUB_TOKEN}|" "$ENV_FILE"
        sed -i "s|GITHUB_OWNER=.*|GITHUB_OWNER=${GITHUB_OWNER}|" "$ENV_FILE"
        sed -i "s|GITHUB_REPO=.*|GITHUB_REPO=${GITHUB_REPO}|" "$ENV_FILE"
        sed -i "s|DATABASE_URL=.*|DATABASE_URL=${DATABASE_URL}|" "$ENV_FILE"
    fi

    echo ""
    echo -e "${GREEN}✓ .env file created${NC}"
fi

# ============================================
# Step 2: PostgreSQL Database Setup
# ============================================
echo ""
echo -e "${YELLOW}Step 2: PostgreSQL Database Setup${NC}"
echo ""

# Source the .env file to get DATABASE_URL
source "$ENV_FILE"

# Extract database name from DATABASE_URL
DB_NAME=$(echo "$DATABASE_URL" | sed -n 's|.*\/\([^?]*\).*|\1|p')

echo "Checking if database '${DB_NAME}' exists..."

# Check if psql is available
if ! command -v psql &> /dev/null; then
    echo -e "${YELLOW}Warning: psql command not found.${NC}"
    echo "Please ensure PostgreSQL is installed and create the database manually:"
    echo "  createdb ${DB_NAME}"
else
    # Check if database exists
    if psql -lqt | cut -d \| -f 1 | grep -qw "$DB_NAME"; then
        echo -e "${GREEN}✓ Database '${DB_NAME}' already exists${NC}"
    else
        echo "Creating database '${DB_NAME}'..."
        read -p "Create database now? (Y/n): " create_db
        if [[ ! "$create_db" =~ ^[Nn]$ ]]; then
            if createdb "$DB_NAME" 2>/dev/null; then
                echo -e "${GREEN}✓ Database '${DB_NAME}' created${NC}"
            else
                echo -e "${YELLOW}Warning: Could not create database automatically.${NC}"
                echo "Please create it manually:"
                echo "  createdb ${DB_NAME}"
                echo "Or with full connection:"
                echo "  psql -c \"CREATE DATABASE ${DB_NAME};\""
            fi
        else
            echo "Skipping database creation. Please create it manually."
        fi
    fi
fi

# ============================================
# Step 3: Claude Code Configuration
# ============================================
echo ""
echo -e "${YELLOW}Step 3: Claude Code Configuration${NC}"
echo ""

# Create .claude directory if it doesn't exist
mkdir -p "$HOME/.claude"

# Build the MCP server config
MCP_CONFIG=$(cat <<EOF
{
  "command": "node",
  "args": ["${SCRIPT_DIR}/dist/index.js"],
  "env": {
    "JIRA_BASE_URL": "${JIRA_BASE_URL}",
    "JIRA_EMAIL": "${JIRA_EMAIL}",
    "JIRA_API_TOKEN": "${JIRA_API_TOKEN}",
    "GITHUB_TOKEN": "${GITHUB_TOKEN}",
    "GITHUB_OWNER": "${GITHUB_OWNER}",
    "GITHUB_REPO": "${GITHUB_REPO}",
    "DATABASE_URL": "${DATABASE_URL}",
    "LOG_LEVEL": "info",
    "LOG_PRETTY": "true"
  }
}
EOF
)

if [ -f "$CLAUDE_CONFIG" ]; then
    echo "Existing Claude Code config found at $CLAUDE_CONFIG"

    # Check if jira-to-pr is already configured
    if grep -q '"jira-to-pr"' "$CLAUDE_CONFIG" 2>/dev/null; then
        echo -e "${YELLOW}Warning: 'jira-to-pr' server already exists in config.${NC}"
        read -p "Update existing configuration? (y/N): " update_config
        if [[ "$update_config" =~ ^[Yy]$ ]]; then
            # Use node to update the JSON properly
            node -e "
                const fs = require('fs');
                const config = JSON.parse(fs.readFileSync('$CLAUDE_CONFIG', 'utf8'));
                config.mcpServers = config.mcpServers || {};
                config.mcpServers['jira-to-pr'] = $MCP_CONFIG;
                fs.writeFileSync('$CLAUDE_CONFIG', JSON.stringify(config, null, 2));
            "
            echo -e "${GREEN}✓ Claude Code config updated${NC}"
        else
            echo "Keeping existing configuration."
        fi
    else
        # Add jira-to-pr to existing config
        echo "Adding 'jira-to-pr' to existing Claude Code config..."
        node -e "
            const fs = require('fs');
            const config = JSON.parse(fs.readFileSync('$CLAUDE_CONFIG', 'utf8'));
            config.mcpServers = config.mcpServers || {};
            config.mcpServers['jira-to-pr'] = $MCP_CONFIG;
            fs.writeFileSync('$CLAUDE_CONFIG', JSON.stringify(config, null, 2));
        "
        echo -e "${GREEN}✓ Claude Code config updated${NC}"
    fi
else
    echo "Creating new Claude Code config..."
    cat > "$CLAUDE_CONFIG" <<EOF
{
  "mcpServers": {
    "jira-to-pr": $MCP_CONFIG
  }
}
EOF
    echo -e "${GREEN}✓ Claude Code config created at $CLAUDE_CONFIG${NC}"
fi

# ============================================
# Step 4: Build the project
# ============================================
echo ""
echo -e "${YELLOW}Step 4: Building the project${NC}"
echo ""

cd "$SCRIPT_DIR"

if [ ! -d "node_modules" ]; then
    echo "Installing dependencies..."
    npm install
fi

echo "Building TypeScript..."
npm run build

echo -e "${GREEN}✓ Build complete${NC}"

# ============================================
# Summary
# ============================================
echo ""
echo -e "${BLUE}=====================================${NC}"
echo -e "${BLUE}  Setup Complete!${NC}"
echo -e "${BLUE}=====================================${NC}"
echo ""
echo -e "${GREEN}The Jira-to-PR MCP Server is now configured.${NC}"
echo ""
echo "Next steps:"
echo "  1. Restart Claude Code to load the new MCP server"
echo "  2. Verify the tools are available by asking Claude Code:"
echo "     'What jira-to-pr tools are available?'"
echo ""
echo "Available tools:"
echo "  • jira_fetch_ticket    - Fetch Jira ticket details"
echo "  • jira_update_status   - Update ticket status"
echo "  • jira_add_comment     - Add comment to ticket"
echo "  • git_create_worktree  - Create isolated worktree"
echo "  • git_commit           - Commit changes"
echo "  • git_push             - Push to remote"
echo "  • github_create_pr     - Create pull request"
echo "  • workflow_start       - Start ticket workflow"
echo "  • workflow_status      - Check workflow status"
echo "  • workflow_list        - List all workflows"
echo ""
echo "Configuration files:"
echo "  • .env: $ENV_FILE"
echo "  • Claude Code: $CLAUDE_CONFIG"
echo ""
