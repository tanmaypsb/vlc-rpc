#!/bin/bash

DIR="$(cd -- "$(dirname -- "$0")" && pwd)"
cd "$DIR" || exit 1

pause() {
    read -p "Press any key to exit . . ."
    exit
}

if ! [ -d "node_modules" ]; then
    if ! npm ci --omit=dev --silent; then
        echo "A problem occurred while installing modules. Ensure that npm is installed."
        pause
        exit 1
    fi
fi

if ! command -v node &> /dev/null; then
    echo "Node.js is not installed. Please install Node.js to run this script."
    pause
else
    if [ -x "node" ]; then
        echo "Detected local Node.js executable, attempting to use it..."
        ./node src/app.js
    else
        echo "Did not detect local Node.js executable, attempting to use npm..."
        npm start
    fi
fi

if [ $? -ne 0 ]; then
    if [ "$1" = "--keep-on-error" ]; then
        pause
    fi
fi
