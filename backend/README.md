# Summary

This is the back end portion of the Trackeats app.  It is a Python-based Flask
app using Waitress as its WSGI app server, deployed in its own
Docker cointainer.  It includes a connector for talking to the app's MySQL 
database, which is deployed deparately in its own Docker container.<br>

The back end contains no graphical user interface whatsoever.  Its only external
interface is a set of REST microservices which act as a proxy bewtween the front
end and the database.<br>

# Starter food administration API

Both operations require an authenticated admin JWT and use the existing
`{"msg": "..."}` error response format. These are additive API changes.

- `POST /api/import/fdc/import`: accepts `fdc_ids` and optional boolean
  `starter_food` (default `false`). When true, successfully imported foods become
  starter foods. When false or omitted, new foods are unmarked and existing foods
  retain their starter status. The response retains the existing import counts,
  items, and per-food failures. Invalid input returns 400; insufficient role 403.
- `PATCH /api/catalog/food/starter`: accepts a non-empty `food_ids` array of positive
  integers and boolean `starter_food`. Sets only the starter flag for those catalog
  foods, atomically. Repeated requests are safe. Returns 200 with deduplicated
  `food_ids`, `starter_food`, and `updated_count` (number of selected foods).
  Invalid input returns 400, insufficient role 403, missing or non-catalog IDs 404
  with no changes, and unexpected failures 500. This endpoint updates an explicit
  selection and has no pagination.

Starter flags determine the catalog foods copied when a new account requests
starter data. Updating these flags does not change existing users' food copies.

# Setting up and building the app

The following command should be executed in an Ubuntu 24.04 WSL virtual machine
on Windows in the project's backend directory.<br>

Create a virtual environment:<br>
```python3 -m venv .venv```

Activate the virtual environment:<br>
```source ./.venv/bin/activate```

To install a new dependency:<br>
```pip install <dependency>```

To install dependencies listed in requirements.txt:<br>
```pip install -r requirements.txt```

To run the app locally:<br>
```python3 app.py```

Note that the back end app does NOT run in the Flask dev server in production.
We use a real WSGI app server instead.  The Flak dev server is only a 
convenience for when you are developing the app locally.<br> 


## User data backups

The web app's **Options** menu exports the signed-in user's data and can import
any single-account backup into that user's account, including backups from
another server. The **Admin** page can export one account or all accounts and
import a single-account backup into any selected destination.

Restoring without an explicit destination, or restoring one account from a
multi-account backup, still matches accounts by ID, username, and creation date
to avoid writing to the wrong accounts. Imports run in one transaction and
don't create accounts or change credentials, sign-in links, or account status.

Choose **Replace existing data** to restore a snapshot, or **Add to existing
data** to keep what's already there. Additive imports keep existing preferences
for matching contexts and reuse foods with the same source and FDC ID, including
their existing servings. Imported recipes and log entries link to those foods,
but historical nutrition and prices are preserved. New log entries appear after
existing entries for the same day. Other records are added as new copies, so
importing the same file repeatedly can create duplicates.

The version 1 file has `format: "trackeats-data"`, `version: 1`, and separate
arrays for `user`, `preferences`, `nutrition`, `food`, `food_serving`,
`recipe`, `ingredient`, and `daily_log_item`. The user section identifies
accounts and stores starter-data setup state. Stored nutrition and price
snapshots are restored as saved, not recalculated. Row IDs are remapped on import.

API calls use the app's bearer token:

| Scope | Download JSON | Upload JSON |
| --- | --- | --- |
| Signed-in account | `GET /api/data/export` | `POST /api/data/import` |
| Admin | `GET /api/db/export` | `POST /api/db/import` |

Admin endpoints accept an optional `?user_id=<id>`. Both import endpoints
accept `mode=add` or `mode=replace` (the default). Imports take the file as
the request body with `Content-Type: application/json` (up to 64 MiB) and
return `users_restored` on success. The legacy development fixture loader is
separate and is not a user backup format.

# Docker Interactions

To store or retrieve any container images from Docker Hub, you need to be logged 
in to Docker Hub.  To do that, you first need to get a personal access token 
from Docker Hub.  On the Docker Hub website, go to your Account Settings, then
the Personal Access Tokens page, and generate a new token.  Be sure to store 
the token somewhere because you can't see it again after it is generated.<br>

To run Docker commands in a WSL Linux VM (e.g., an Ubuntu 24.04 command prompt),
you must have the "Use the WSL 2 based engine" option enabled in the General
Settings of the Docker Desktop app for Windows.  (You may have to restart the app 
after enabling this setting.)  Also, you must have started Docker Desktop at some
point since your last reboot.  Doing so starts the Docker Engine as a background 
daemon.  You can immediately close Docker Desktop after it has initialized.<br>

## Locally

Make sure you are in the backend directory when you run any of these commands.
Naturally, I have written shell scripts to do all these things and more with far
fewer keystrokes.  Look in the ./bin/ directory.<br>

Log on to Docker.  When prompted, provide your Docker Hub personal access token:<br>
```docker login -u <username>```
This is only necessary once.  I think.  TBH I'm not sure what the rules are, but
I haven't had to do it in months.<br>

To build the Docker image (note the . on the end):<br>
```docker build -t lastcallsoftware/trackeats-backend .```

To run the Docker image locally:<br>
```docker run -d -p 8080:8080 lastcallsoftware/trackeats-backend```

To push the image to Docker Hub:<br>
```docker push lastcallsoftware/trackeats-backend```

To see all images you have built:
```docker image ls -a```

To delete inactive images:
```docker image prune```

## On the Trackeats server

To deploy and execute the back end app on the Trackeats server, ssh onto the
server and follow these instructions:

To pull the image file from Docker Hub:<br>
```sudo docker pull lastcallsoftware/trackeats-backend```

To run the Docker image on the server in a container:<br>
```sudo docker run -d -p:8080 lastcallsoftware/trackeats-backend```
