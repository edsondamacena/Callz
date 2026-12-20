package main

import (
	"bufio"
	"context"
	"embed"
	"errors"
	"fmt"
	"log"
	"mime"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

//go:embed web
var webFS embed.FS

type Config struct {
	Listen       string
	DBPath       string
	DownloadsDir string
	LKPublicURL  string
	LKAPIURL     string
	LKKey        string
	LKSecret     string
	TrustProxy   bool
	PublicURL    string
}

type App struct {
	cfg      Config
	db       *DB
	lim      *limiter
	lk       *LiveKit
	mod      *moderation
	presence *presence
	replaced *replacedSessions
	mail     *mailer // nil: no e-mail resets
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func init() {
	_ = mime.AddExtensionType(".webmanifest", "application/manifest+json")
	_ = mime.AddExtensionType(".wasm", "application/wasm")
	_ = mime.AddExtensionType(".woff2", "font/woff2")
}

func main() {
	cfg := Config{
		Listen:       env("LISTEN_ADDR", "127.0.0.1:8080"),
		DBPath:       env("DB_PATH", "opencall.db"),
		DownloadsDir: os.Getenv("DOWNLOADS_DIR"),
		LKPublicURL:  env("LIVEKIT_URL", "ws://localhost:7880"),
		LKAPIURL:     env("LIVEKIT_API_URL", "http://127.0.0.1:7880"),
		LKKey:        os.Getenv("LIVEKIT_API_KEY"),
		LKSecret:     os.Getenv("LIVEKIT_API_SECRET"),
		TrustProxy:   os.Getenv("TRUST_PROXY") == "1",
		PublicURL:    env("PUBLIC_URL", "https://opencall.ddns.net"),
	}

	db, err := openDB(cfg.DBPath)
	if err != nil {
		log.Fatalf("banco de dados: %v", err)
	}
	defer db.Close()

	if len(os.Args) > 1 {
		if err := runCLI(db, os.Args[1:]); err != nil {
			fmt.Fprintln(os.Stderr, "erro:", err)
			os.Exit(1)
		}
		return
	}

	if cfg.LKKey == "" || len(cfg.LKSecret) < 32 {
		log.Fatal("LIVEKIT_API_KEY e LIVEKIT_API_SECRET (mínimo 32 caracteres) são obrigatórios")
	}
	afkID, err := bootstrap(db)
	if err != nil {
		log.Fatalf("bootstrap: %v", err)
	}

	app := &App{cfg: cfg, db: db, lim: newLimiter(), lk: newLiveKit(cfg), mod: newModeration(), presence: newPresence(), replaced: &replacedSessions{m: map[string]time.Time{}}, mail: mailerFromEnv()}
	if app.mail != nil {
		log.Printf("redefinição de senha por e-mail: ativa (%s)", app.mail.host)
	}
	app.mod.afkRoom = roomName(&Channel{ID: afkID})

	go app.cleanupRooms()
	go func() {
		for range time.Tick(time.Hour) {
			db.purgeExpiredSessions()
			app.lim.gc()
		}
	}()

	srv := &http.Server{
		Addr:              cfg.Listen,
		Handler:           app.routes(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("opencall-server ouvindo em %s (LiveKit público: %s)", cfg.Listen, cfg.LKPublicURL)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
}

// bootstrap creates the first admin and a default channel on an empty database.
func bootstrap(db *DB) (int64, error) {
	// ADMIN_USERS are the general admins: created on first start with a random
	// password, and protected from being demoted, disabled or deleted.
	var created []string
	for _, name := range strings.Split(env("ADMIN_USERS", "admin"), ",") {
		name = strings.ToLower(strings.TrimSpace(name))
		if name == "" {
			continue
		}
		u, err := db.userByName(name)
		if errors.Is(err, errNotFound) {
			pass := randomPassword(16)
			if u, err = db.createUser(name, name, pass, true); err != nil {
				return 0, err
			}
			created = append(created, name+"  "+pass)
		} else if err != nil {
			return 0, err
		}
		if err := db.setUserFlag(u.ID, "protected", true); err != nil {
			return 0, err
		}
		if err := db.setUserFlag(u.ID, "is_admin", true); err != nil {
			return 0, err
		}
	}
	if len(created) > 0 {
		f := filepath.Join(filepath.Dir(env("DB_PATH", "opencall.db")), "senhas-iniciais.txt")
		body := "Administradores gerais criados (troque a senha no primeiro login):\n" + strings.Join(created, "\n") + "\n"
		if err := os.WriteFile(f, []byte(body), 0o600); err != nil {
			log.Printf("não consegui gravar %s: %v", f, err)
		}
		log.Printf("Administradores gerais criados; usuários e senhas em %s", f)
	}
	return db.ensureFixedRooms()
}

func runCLI(db *DB, args []string) error {
	switch args[0] {
	case "admin-reset":
		if len(args) != 2 {
			return errors.New("uso: opencall-server admin-reset <usuario>   (senha lida da entrada padrão)")
		}
		fmt.Fprint(os.Stderr, "Nova senha: ")
		line, err := bufio.NewReader(os.Stdin).ReadString('\n')
		if err != nil && line == "" {
			return err
		}
		pass := strings.TrimRight(line, "\r\n")
		if err := validatePassword(pass); err != nil {
			return err
		}
		if err := db.upsertAdmin(args[1], pass); err != nil {
			return err
		}
		fmt.Fprintf(os.Stderr, "Usuário %q agora é administrador ativo com a nova senha.\n", args[1])
		return nil
	case "create-admin":
		// A regular admin (not a protected general admin) whose password is final.
		if len(args) < 2 || len(args) > 3 {
			return errors.New("uso: opencall-server create-admin <usuario> [nome]   (senha lida da entrada padrão)")
		}
		name := strings.ToLower(strings.TrimSpace(args[1]))
		if err := validateUsername(name); err != nil {
			return err
		}
		display := name
		if len(args) == 3 {
			display = args[2]
		}
		line, err := bufio.NewReader(os.Stdin).ReadString('\n')
		if err != nil && line == "" {
			return err
		}
		pass := strings.TrimRight(line, "\r\n")
		if err := validatePassword(pass); err != nil {
			return err
		}
		u, err := db.createUser(name, display, pass, true)
		if err != nil {
			return err
		}
		if _, err := db.Exec("UPDATE users SET must_change=0 WHERE id=?", u.ID); err != nil {
			return err
		}
		fmt.Fprintf(os.Stderr, "Administrador %q criado.\n", name)
		return nil
	case "force-reset":
		// Gives each user a temporary password they must replace on next login.
		if len(args) < 2 {
			return errors.New("uso: opencall-server force-reset <usuario> [usuario...]")
		}
		for _, name := range args[1:] {
			u, err := db.userByName(strings.ToLower(name))
			if err != nil {
				return fmt.Errorf("%s: %w", name, err)
			}
			pass := randomPassword(12)
			if err := db.setPassword(u.ID, pass, true); err != nil {
				return err
			}
			fmt.Printf("%s  %s\n", u.Username, pass)
		}
		return nil
	default:
		return fmt.Errorf("comando desconhecido %q (disponível: admin-reset, create-admin, force-reset)", args[0])
	}
}
